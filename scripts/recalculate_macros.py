#!/usr/bin/env python3
"""
Recalculates meal and daily macros/calories in current-week.json
from actual ingredient quantities and src/data/nutrition_db.json.
"""

import argparse
import json
import re
import unicodedata
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = PROJECT_ROOT / "src" / "data"
NUTRITION_DB_PATH = DATA_DIR / "nutrition_db.json"
CURRENT_WEEK_PATH = DATA_DIR / "current-week.json"


def _normalize(text: str) -> str:
    text = unicodedata.normalize("NFKD", text.lower())
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = re.sub(r"\s+", " ", text).strip()
    return text


def load_nutrition_db(db_path: Path = NUTRITION_DB_PATH) -> Dict[str, Any]:
    with open(db_path, "r", encoding="utf-8") as f:
        return json.load(f)


def parse_qty_to_grams(qty: str, unit_equivalents: Dict[str, float]) -> Optional[float]:
    if not qty:
        return None
    q = _normalize(qty)

    # 1. Explicit gram/ml weight inside parentheses e.g. "2 pz (~120g)" or "1 fetta (~150g)"
    paren_match = re.search(r"\(~?(\d+(?:[.,]\d+)?)\s*(g|gr|ml)\b", q)
    if paren_match:
        return float(paren_match.group(1).replace(",", "."))

    # 2. Direct grams/ml e.g. "150g", "200 ml", "1.5 kg"
    direct_match = re.search(r"(\d+(?:[.,]\d+)?)\s*(kg|g|gr|ml|l)\b", q)
    if direct_match:
        val = float(direct_match.group(1).replace(",", "."))
        unit = direct_match.group(2)
        if unit in ("kg", "l"):
            return val * 1000.0
        return val

    # 3. Count + unit equivalent e.g. "2 uova", "1 pizza"
    count_match = re.match(r"(\d+(?:[.,]\d+)?)\s+([a-z\s.]+)", q)
    if count_match:
        count = float(count_match.group(1).replace(",", "."))
        unit_label = count_match.group(2).strip()
        for k, grams in unit_equivalents.items():
            if _normalize(k) in unit_label:
                return count * float(grams)

    # 4. Qualitative units e.g. "succo q.b."
    for k, grams in unit_equivalents.items():
        if _normalize(k) in q:
            return float(grams)

    return None


def find_nutrition_entry(
    ingredient_name: str, db: Dict[str, Any]
) -> Optional[Tuple[str, Dict[str, Any]]]:
    norm_name = _normalize(ingredient_name)
    items = db.get("items", {})

    # 1. Exact alias or key match
    for key, entry in items.items():
        if _normalize(key) == norm_name:
            return key, entry
        for alias in entry.get("aliases", []):
            if _normalize(alias) == norm_name:
                return key, entry

    # 2. Substring match (longest key first for specificity)
    for key, entry in sorted(items.items(), key=lambda kv: len(kv[0]), reverse=True):
        norm_key = _normalize(key)
        if norm_key in norm_name or norm_name in norm_key:
            return key, entry
        for alias in entry.get("aliases", []):
            norm_alias = _normalize(alias)
            if norm_alias in norm_name or norm_name in norm_alias:
                return key, entry

    return None


def recalculate_plan_macros(
    plan: Dict[str, Any], db_path: Path = NUTRITION_DB_PATH
) -> Dict[str, Any]:
    """
    Computes exact meal & daily macros from ingredients + nutrition_db.json.
    Returns a report dict with missing_ingredients and per-day summaries.
    """
    db = load_nutrition_db(db_path)
    unit_equivalents = db.get("unit_equivalents_g", {})
    missing_ingredients: List[str] = []
    unparsed_quantities: List[str] = []
    day_reports: List[Dict[str, Any]] = []

    for day in plan.get("days", []):
        daily_kcal = 0.0
        daily_p = 0.0
        daily_c = 0.0
        daily_f = 0.0
        daily_fib = 0.0

        for slot_name, meal in day.get("meals", {}).items():
            m_kcal = 0.0
            m_p = 0.0
            m_c = 0.0
            m_f = 0.0
            m_fib = 0.0
            all_matched = True

            for ing in meal.get("ingredients", []):
                name = ing.get("name", "")
                qty = ing.get("qty", "")
                found = find_nutrition_entry(name, db)
                if not found:
                    all_matched = False
                    if name not in missing_ingredients:
                        missing_ingredients.append(name)
                    continue

                grams = parse_qty_to_grams(qty, unit_equivalents)
                if grams is None:
                    all_matched = False
                    tag = f"{name} ({qty})"
                    if tag not in unparsed_quantities:
                        unparsed_quantities.append(tag)
                    continue

                per100 = found[1]["per_100g"]
                factor = grams / 100.0
                m_kcal += per100["kcal"] * factor
                m_p += per100["proteins_g"] * factor
                m_c += per100["carbs_g"] * factor
                m_f += per100["fats_g"] * factor
                m_fib += per100.get("fiber_g", 0.0) * factor

            if all_matched and meal.get("ingredients"):
                meal["kcal"] = int(round(m_kcal))
                meal["macros"] = {
                    "proteins_g": int(round(m_p)),
                    "carbs_g": int(round(m_c)),
                    "fats_g": int(round(m_f)),
                }

            daily_kcal += meal.get("kcal", 0)
            daily_p += meal.get("macros", {}).get("proteins_g", 0)
            daily_c += meal.get("macros", {}).get("carbs_g", 0)
            daily_f += meal.get("macros", {}).get("fats_g", 0)
            daily_fib += m_fib

        old_daily = dict(day.get("daily_macros", {}))
        day["daily_macros"] = {
            "kcal": int(daily_kcal),
            "proteins_g": int(daily_p),
            "carbs_g": int(daily_c),
            "fats_g": int(daily_f),
        }
        day_reports.append(
            {
                "day": day.get("day_name"),
                "old": old_daily,
                "new": day["daily_macros"],
                "fiber_g": int(round(daily_fib)),
            }
        )

    return {
        "missing_ingredients": missing_ingredients,
        "unparsed_quantities": unparsed_quantities,
        "days": day_reports,
    }


def main():
    parser = argparse.ArgumentParser(
        description="Recalculate meal macros from nutrition_db.json"
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Write recalculated macros back to current-week.json",
    )
    args = parser.parse_args()

    with open(CURRENT_WEEK_PATH, "r", encoding="utf-8") as f:
        plan = json.load(f)

    report = recalculate_plan_macros(plan)
    print("Missing ingredients:", report["missing_ingredients"])
    print("Unparsed quantities:", report["unparsed_quantities"])
    for d in report["days"]:
        print(
            f"  {d['day']:10s} | old={d['old']} -> new={d['new']} (fibra ~{d['fiber_g']}g)"
        )

    if args.apply:
        with open(CURRENT_WEEK_PATH, "w", encoding="utf-8") as f:
            json.dump(plan, f, indent=2, ensure_ascii=False)
            f.write("\n")
        print(f"Updated {CURRENT_WEEK_PATH}")


if __name__ == "__main__":
    main()
