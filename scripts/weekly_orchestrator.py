#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Meal Planner Dashboard — Saturday Morning Weekly Orchestrator.

Coordinates the complete end-to-end Saturday automation cycle:
1. Calculates upcoming week date range (Saturday to Friday) & ISO week ID.
2. Generates/validates weekly meal plan (35 meals, 2063 kcal target, 14 protein slots, Pizza Margherita free meal)
   using Gemini API (model 'gemini-3.8-flash') or verified Dr. Caglioni seasonal plan.
3. Ensures high-resolution WebP dish images in public/recipes/.
4. Updates src/data/current-week.json with synchronized cart summary.
5. Populates Esselunga online shopping cart via Playwright (scripts/esselunga_cart_filler.py)
   with strict 3-layer NO-CHECKOUT safety guardrails.
6. Commits and pushes changes to GitHub (Git-as-CMS) triggering continuous deployment on Vercel.
7. Dispatches rich HTML summary notification via telegram-antigravity-bridge/send_alert.py
   with live Vercel link (https://meal-planner-dashboard-gold.vercel.app).
"""

import os
import sys
import json
import time
import shutil
import hashlib
import logging
import argparse
import mimetypes
import subprocess
from pathlib import Path
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional, Any, Tuple

# Reconfigure stdout for UTF-8 on Windows
if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

# Project Directory Structure
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))
SRC_DIR = PROJECT_ROOT / "src"
DATA_DIR = SRC_DIR / "data"
PUBLIC_DIR = PROJECT_ROOT / "public"
RECIPES_DIR = PUBLIC_DIR / "recipes"
SCRIPTS_DIR = PROJECT_ROOT / "scripts"
LOGS_DIR = PROJECT_ROOT / "logs"

CURRENT_WEEK_PATH = DATA_DIR / "current-week.json"
PANTRY_TAXONOMY_PATH = DATA_DIR / "pantry_taxonomy.json"
MEAL_FEEDBACK_PATH = DATA_DIR / "meal-feedback.json"
INVENTORY_PATH = DATA_DIR / "inventory.json"
PREFERENCES_PATH = DATA_DIR / "preferences.json"
CATALOG_PRICES_PATH = DATA_DIR / "esselunga_catalog_prices.json"
NUTRITION_DB_PATH = DATA_DIR / "nutrition_db.json"
DISPENSA_SYNC_STATE_PATH = DATA_DIR / "dispensa_sync_state.json"
DEFAULT_DISPENSA_DIR = Path(r"G:\Il mio Drive\Assistente Personale\File utili per Jarvis\Dispensa")
SUPPORTED_PHOTO_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"}
VALID_INVENTORY_STATUSES = {"disponibile", "da_smaltire", "in_esaurimento", "riservato"}
DEFAULT_GEMINI_MODELS = (
    "gemini-4-hydrogen",
    "gemini-3.8-flash",
    "gemini-3.7-flash",
    "gemini-3.6-flash",
)
CART_FILLER_SCRIPT = SCRIPTS_DIR / "esselunga_cart_filler.py"
IMAGE_GENERATOR_SCRIPT = SCRIPTS_DIR / "generate_dish_images.py"
DEFAULT_ALERT_SCRIPT = Path(r"C:\Users\david\Desktop\Progetti\telegram-antigravity-bridge\send_alert.py")

# Production Endpoints & Constants
DEFAULT_VERCEL_URL = "https://meal-planner-dashboard-gold.vercel.app"
DEFAULT_ESSELUNGA_CART_URL = "https://spesaonline.esselunga.it/commerce/nav/supermercato/carrello"
DR_CAGLIONI_TARGET = {
    "kcal": 2063,
    "carbs_g": 251,
    "proteins_g": 112,
    "fats_g": 68,
    "fiber_g": 42
}

# Logger setup
logger = logging.getLogger("weekly_orchestrator")


def setup_logging(log_file: Optional[Path] = None) -> logging.Logger:
    """Configures dual console and file logging with ISO timestamps."""
    if log_file is None:
        LOGS_DIR.mkdir(parents=True, exist_ok=True)
        log_file = LOGS_DIR / "orchestrator.log"
    else:
        log_file.parent.mkdir(parents=True, exist_ok=True)

    logger.setLevel(logging.INFO)
    for h in list(logger.handlers):
        try:
            h.close()
        except Exception:
            pass
        logger.removeHandler(h)

    formatter = logging.Formatter(
        "%(asctime)s [%(levelname)s] %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S"
    )

    # Console Handler
    console_handler = logging.StreamHandler(sys.stdout)
    console_handler.setFormatter(formatter)
    logger.addHandler(console_handler)

    # File Handler
    try:
        file_handler = logging.FileHandler(log_file, encoding="utf-8")
        file_handler.setFormatter(formatter)
        logger.addHandler(file_handler)
    except PermissionError:
        # File is already held open by runner process (e.g. run_weekly.bat stdout redirection)
        pass
    except Exception as e:
        logger.debug(f"Could not attach file logger: {e}")

    return logger


def calculate_week_window(reference_date: Optional[datetime] = None) -> Tuple[datetime, datetime, str]:
    """
    Calculates the upcoming weekly plan window (Saturday to Friday).
    When running on Friday morning (or any prior weekday), calculates the immediate next Saturday.
    When running on Saturday, considers today the week start.
    Returns: (week_start_date, week_end_date, iso_week_id)
    """
    if reference_date is None:
        reference_date = datetime.now()

    # Italian medical plan runs Saturday (weekday 5) through Friday (weekday 4)
    # reference_date.weekday(): Mon=0, Tue=1, Wed=2, Thu=3, Fri=4, Sat=5, Sun=6
    weekday = reference_date.weekday()
    if weekday == 5:
        # Today is Saturday
        days_ahead = 0
    else:
        # Calculate days until next Saturday
        days_ahead = (5 - weekday) % 7

    start_date = (reference_date + timedelta(days=days_ahead)).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    end_date = start_date + timedelta(days=6)

    iso_year, iso_week, _ = start_date.isocalendar()
    week_id = f"{iso_year}-W{iso_week:02d}"

    return start_date, end_date, week_id


def load_pantry_taxonomy(taxonomy_path: Path = PANTRY_TAXONOMY_PATH) -> Dict[str, Any]:
    """Loads out-of-stock equivalent mappings."""
    if taxonomy_path.exists():
        with open(taxonomy_path, "r", encoding="utf-8") as f:
            return json.load(f)
    return {}


def load_current_plan(data_path: Path = CURRENT_WEEK_PATH) -> Optional[Dict[str, Any]]:
    """Loads existing current-week.json data if present."""
    if data_path.exists():
        with open(data_path, "r", encoding="utf-8") as f:
            return json.load(f)
    return None


def load_active_disliked_combinations(
    feedback_path: Path = MEAL_FEEDBACK_PATH,
    reference_date: Optional[datetime] = None,
) -> List[Dict[str, Any]]:
    """Returns disliked ingredient combinations whose exponential cooldown (1y->2y->4y...) is still active."""
    if not feedback_path.exists():
        return []
    try:
        with open(feedback_path, "r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception:
        return []

    today_iso = (reference_date or datetime.now(timezone.utc)).strftime("%Y-%m-%d")
    active = []
    for combo in data.get("disliked_combinations", []):
        retest_after = combo.get("retest_after", "")
        if retest_after > today_iso:
            active.append(combo)
    return active


def load_recent_meal_notes(
    feedback_path: Path = MEAL_FEEDBACK_PATH,
    max_notes: int = 20,
) -> List[Dict[str, Any]]:
    """Returns recent non-empty user meal notes sorted newest first."""
    if not feedback_path.exists():
        return []
    try:
        with open(feedback_path, "r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception:
        return []

    raw_notes = data.get("meal_notes", {})
    if not isinstance(raw_notes, dict):
        return []

    notes: List[Dict[str, Any]] = []
    for note in raw_notes.values():
        if not isinstance(note, dict):
            continue
        text = str(note.get("text", "")).strip()
        if not text:
            continue
        notes.append({**note, "text": text})

    notes.sort(
        key=lambda n: str(n.get("updated_at") or n.get("date") or ""),
        reverse=True,
    )
    return notes[:max_notes]


def _extract_json_payload(raw_text: str) -> Any:
    """Strips optional markdown code fences and parses JSON."""
    cleaned = raw_text.strip()
    if "```json" in cleaned:
        cleaned = cleaned.split("```json", 1)[1].split("```", 1)[0].strip()
    elif "```" in cleaned:
        cleaned = cleaned.split("```", 1)[1].split("```", 1)[0].strip()
    return json.loads(cleaned)


def _is_transient_gemini_error(err: Exception) -> bool:
    msg = str(err).upper()
    return any(tok in msg for tok in ("503", "429", "UNAVAILABLE", "RESOURCE_EXHAUSTED", "HIGH DEMAND", "TIMEOUT"))


def _call_gemini_with_fallback(
    client: Any,
    contents: Any,
    response_mime_type: Optional[str] = None,
    max_retries_per_model: int = 2,
) -> Any:
    """Calls Gemini generate_content iterating over DEFAULT_GEMINI_MODELS with transient retry."""
    last_err: Optional[Exception] = None
    gen_config = None
    if response_mime_type:
        try:
            from google.genai import types as genai_types
            gen_config = genai_types.GenerateContentConfig(
                response_mime_type=response_mime_type
            )
        except Exception:
            gen_config = None

    for model_name in DEFAULT_GEMINI_MODELS:
        for attempt in range(1, max_retries_per_model + 1):
            try:
                kwargs: Dict[str, Any] = {"model": model_name, "contents": contents}
                if gen_config is not None:
                    kwargs["config"] = gen_config
                return client.models.generate_content(**kwargs)
            except Exception as err:
                last_err = err
                if attempt < max_retries_per_model and _is_transient_gemini_error(err):
                    wait_s = 2 * attempt
                    logger.warning(
                        f"Gemini model '{model_name}' transient error (attempt {attempt}/{max_retries_per_model}): {err}. Retrying in {wait_s}s..."
                    )
                    time.sleep(wait_s)
                    continue
                logger.warning(f"Gemini model '{model_name}' failed: {err}")
                break

    if last_err is not None:
        raise last_err
    raise RuntimeError("No Gemini models configured.")


def _call_antigravity_cli_fallback(
    prompt: str,
    logs_dir: Path = LOGS_DIR,
    timeout: int = 240,
) -> Optional[str]:
    """Invokes local Antigravity CLI (agy -p) as a fallback when Gemini API models fail."""
    agy_bin = shutil.which("agy")
    if not agy_bin:
        default_agy = Path(r"C:\Users\david\AppData\Local\agy\bin\agy.exe")
        if default_agy.exists():
            agy_bin = str(default_agy)
    if not agy_bin:
        logger.warning("Antigravity CLI (agy) not found; skipping CLI fallback.")
        return None

    logs_dir.mkdir(parents=True, exist_ok=True)
    prompt_file = logs_dir / "antigravity_fallback_prompt.txt"
    try:
        prompt_file.write_text(prompt, encoding="utf-8")
        logger.info("Invoking local Antigravity CLI (agy) fallback for weekly meal plan generation...")
        res = subprocess.run(
            [
                agy_bin,
                "--disable-slash-commands",
                "--output-format",
                "text",
                "-p",
                f"Read the file {prompt_file} and return ONLY the raw valid JSON requested, with no markdown fences or extra commentary.",
            ],
            cwd=str(PROJECT_ROOT),
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
        if res.returncode == 0 and res.stdout and res.stdout.strip():
            logger.info("Antigravity CLI fallback returned a response.")
            return res.stdout.strip()
        logger.warning(
            f"Antigravity CLI fallback exited with code {res.returncode}: {(res.stderr or res.stdout or '').strip()[:300]}"
        )
        return None
    except Exception as cli_err:
        logger.warning(f"Antigravity CLI fallback failed: {cli_err}")
        return None
    finally:
        try:
            if prompt_file.exists():
                prompt_file.unlink()
        except Exception:
            pass


def git_pull_latest(repo_dir: Path = PROJECT_ROOT, dry_run: bool = False) -> bool:
    """Pulls latest remote commits (e.g. mobile feedback/notes) before weekly run."""
    if dry_run:
        logger.info("[DRY-RUN] Skipping git pull --rebase origin main.")
        return True
    try:
        res = subprocess.run(
            ["git", "pull", "--rebase", "--autostash", "origin", "main"],
            cwd=str(repo_dir),
            capture_output=True,
            text=True,
            check=False,
        )
        if res.returncode == 0:
            logger.info("Synchronized repository with origin/main.")
            return True
        logger.warning(
            f"git pull returned code {res.returncode}: {res.stderr.strip() or res.stdout.strip()}"
        )
        return False
    except Exception as err:
        logger.warning(f"git pull failed cleanly (continuing locally): {err}")
        return False


def _load_json_dict(path: Path) -> Dict[str, Any]:
    if not path.exists():
        return {}
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def load_inventory(inventory_path: Path = INVENTORY_PATH) -> Dict[str, Any]:
    """Loads household inventory JSON if present."""
    return _load_json_dict(inventory_path)


def load_preferences(preferences_path: Path = PREFERENCES_PATH) -> Dict[str, Any]:
    """Loads Davide & Cecilia dietary preferences JSON if present."""
    return _load_json_dict(preferences_path)


def load_catalog_prices(prices_path: Path = CATALOG_PRICES_PATH) -> Dict[str, Any]:
    """Loads Esselunga historical catalog prices JSON if present."""
    return _load_json_dict(prices_path)


def load_recent_consumed_summary(
    feedback_path: Path = MEAL_FEEDBACK_PATH,
) -> Dict[str, Any]:
    """Extracts eaten meals and consumed ingredients from meal-feedback.json."""
    data = _load_json_dict(feedback_path)
    eaten_raw = data.get("eaten_meals", {})
    eaten_list: List[Dict[str, Any]] = []
    if isinstance(eaten_raw, dict):
        for entry in eaten_raw.values():
            if isinstance(entry, dict):
                eaten_list.append(entry)
    consumed = data.get("consumed_ingredients", {})
    return {
        "eaten_meals": eaten_list,
        "consumed_ingredients": consumed if isinstance(consumed, dict) else {},
    }


def load_dispensa_sync_state(
    state_path: Path = DISPENSA_SYNC_STATE_PATH,
) -> Dict[str, Any]:
    """Loads Dispensa photo SHA-256 tracking state."""
    data = _load_json_dict(state_path)
    processed = data.get("processed_photos")
    if not isinstance(processed, dict):
        processed = {}
    return {
        "last_checked": data.get("last_checked"),
        "latest_photo_mtime": data.get("latest_photo_mtime"),
        "processed_photos": processed,
    }


def save_dispensa_sync_state(
    state: Dict[str, Any],
    state_path: Path = DISPENSA_SYNC_STATE_PATH,
) -> None:
    """Persists Dispensa photo tracking state atomically."""
    state_path.parent.mkdir(parents=True, exist_ok=True)
    with open(state_path, "w", encoding="utf-8") as f:
        json.dump(state, f, indent=2, ensure_ascii=False)


def compute_file_sha256(file_path: Path) -> str:
    """Computes hex SHA-256 digest of a file in 64KB chunks."""
    digest = hashlib.sha256()
    with open(file_path, "rb") as f:
        while True:
            chunk = f.read(65536)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest()


def scan_dispensa_photos(
    dispensa_dir: Path = DEFAULT_DISPENSA_DIR,
    state_path: Path = DISPENSA_SYNC_STATE_PATH,
) -> List[Dict[str, Any]]:
    """Returns metadata for Dispensa photos newer than latest_photo_mtime whose SHA-256 is unprocessed."""
    if not dispensa_dir.exists() or not dispensa_dir.is_dir():
        return []

    state = load_dispensa_sync_state(state_path)
    processed = state.get("processed_photos", {})
    latest_mtime = state.get("latest_photo_mtime")

    new_photos: List[Dict[str, Any]] = []
    for entry in sorted(dispensa_dir.iterdir(), key=lambda p: p.name.lower()):
        if not entry.is_file():
            continue
        if entry.name.startswith(".") or entry.name.lower() == "desktop.ini":
            continue
        if entry.suffix.lower() not in SUPPORTED_PHOTO_EXTENSIONS:
            continue
        stat = entry.stat()
        mtime_iso = datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        if latest_mtime and mtime_iso <= str(latest_mtime):
            continue
        sha = compute_file_sha256(entry)
        if sha in processed:
            continue
        new_photos.append(
            {
                "path": entry,
                "filename": entry.name,
                "sha256": sha,
                "size_bytes": stat.st_size,
                "file_mtime": mtime_iso,
            }
        )
    return new_photos


def merge_photo_findings_into_inventory(
    inventory: Dict[str, Any],
    findings: Dict[str, Any],
    now_iso: str,
    source_label: str,
    latest_photo_mtime: Optional[str] = None,
) -> Tuple[Dict[str, Any], List[str], List[str]]:
    """Merges Vision findings (updated_items & added_items) into inventory without duplicating items."""
    updated_inv = json.loads(json.dumps(inventory)) if inventory else {}
    sections = updated_inv.setdefault("sections", [])
    section_labels = {
        "frigorifero": "Frigorifero",
        "freezer": "Freezer",
        "dispensa": "Dispensa",
        "casa_detersivi": "Casa e Detersivi",
        "riservati": "Riservati (Regali — Non Usare)",
    }

    section_map: Dict[str, Dict[str, Any]] = {}
    for sec in sections:
        if isinstance(sec, dict) and sec.get("id"):
            sec.setdefault("items", [])
            section_map[sec["id"]] = sec

    def _get_or_create_section(sec_id: str) -> Dict[str, Any]:
        target_id = sec_id if sec_id in section_labels else "dispensa"
        if target_id not in section_map:
            new_sec = {
                "id": target_id,
                "label": section_labels[target_id],
                "items": [],
            }
            sections.append(new_sec)
            section_map[target_id] = new_sec
        return section_map[target_id]

    def _norm(val: Any) -> str:
        return str(val or "").strip().lower()

    def _is_manual_newer_than_photo(item: Dict[str, Any]) -> bool:
        if not latest_photo_mtime:
            return False
        mo = item.get("manual_override")
        if not isinstance(mo, dict):
            return False
        mo_ts = str(mo.get("updated_at") or "").strip()
        return bool(mo_ts and mo_ts > str(latest_photo_mtime))

    def _clear_manual_override(item: Dict[str, Any]) -> None:
        item.pop("manual_override", None)
        item.pop("depleted", None)
        item.pop("depleted_at", None)

    def _find_item(name_norm: str, preferred_section: Optional[str] = None) -> Optional[Dict[str, Any]]:
        if not name_norm:
            return None
        if preferred_section and preferred_section in section_map:
            for item in section_map[preferred_section].get("items", []):
                if _norm(item.get("name")) == name_norm:
                    return item
        for sec in sections:
            for item in sec.get("items", []):
                if _norm(item.get("name")) == name_norm:
                    return item
        return None

    added_names: List[str] = []
    updated_names: List[str] = []

    for upd in findings.get("updated_items", []) or []:
        if not isinstance(upd, dict):
            continue
        existing_name = str(upd.get("existing_name") or upd.get("name") or "").strip()
        if not existing_name:
            continue
        sec_id = str(upd.get("section_id") or "dispensa").strip()
        match = _find_item(_norm(existing_name), preferred_section=sec_id)
        if not match:
            continue
        if _is_manual_newer_than_photo(match):
            continue
        if upd.get("qty"):
            match["qty"] = str(upd["qty"]).strip()
        cand_status = str(upd.get("status") or "").strip()
        if cand_status in VALID_INVENTORY_STATUSES:
            match["status"] = cand_status
        if upd.get("notes"):
            new_note = str(upd["notes"]).strip()
            old_note = str(match.get("notes") or "").strip()
            if new_note and new_note not in old_note:
                match["notes"] = f"{old_note}; {new_note}".strip("; ") if old_note else new_note
        if latest_photo_mtime:
            _clear_manual_override(match)
        updated_names.append(match["name"])

    for add in findings.get("added_items", []) or []:
        if not isinstance(add, dict):
            continue
        item_name = str(add.get("name") or "").strip()
        if not item_name:
            continue
        sec_id = str(add.get("section_id") or "dispensa").strip()
        cand_status = str(add.get("status") or "disponibile").strip()
        valid_status = cand_status if cand_status in VALID_INVENTORY_STATUSES else "disponibile"
        item_qty = str(add.get("qty") or "1 pz").strip()
        item_notes = str(add.get("notes") or "").strip()

        existing = _find_item(_norm(item_name), preferred_section=sec_id)
        if existing:
            if _is_manual_newer_than_photo(existing):
                continue
            if item_qty:
                existing["qty"] = item_qty
            existing["status"] = valid_status
            if item_notes:
                existing["notes"] = item_notes
            if latest_photo_mtime:
                _clear_manual_override(existing)
            if existing["name"] not in updated_names:
                updated_names.append(existing["name"])
        else:
            target_sec = _get_or_create_section(sec_id)
            new_entry: Dict[str, Any] = {
                "name": item_name,
                "qty": item_qty,
                "status": valid_status,
            }
            if item_notes:
                new_entry["notes"] = item_notes
            target_sec["items"].append(new_entry)
            added_names.append(item_name)

    # Remove items missing from new photos (foto = verità attuale, salvo modifica manuale più recente)
    removed_raw = findings.get("removed_items", []) or []
    food_sections = {"frigorifero", "freezer", "dispensa"}
    for rem in removed_raw:
        if isinstance(rem, str):
            rem_norm = _norm(rem)
            target_secs = food_sections
        elif isinstance(rem, dict):
            rem_norm = _norm(rem.get("name") or rem.get("existing_name"))
            sec_override = str(rem.get("section_id") or "").strip()
            target_secs = {sec_override} if sec_override else food_sections
        else:
            continue
        if not rem_norm:
            continue
        for sec in sections:
            if sec.get("id") not in target_secs:
                continue
            sec["items"] = [
                item for item in sec.get("items", [])
                if _norm(item.get("name")) != rem_norm or _is_manual_newer_than_photo(item)
            ]

    updated_inv["last_updated"] = now_iso
    updated_inv["last_source"] = source_label
    return updated_inv, added_names, updated_names


def update_nutrition_db_from_findings(
    nutrition_findings: List[Dict[str, Any]],
    db_path: Path = NUTRITION_DB_PATH,
    now_iso: Optional[str] = None,
) -> List[str]:
    """Updates nutrition_db.json with label-read or category-estimated values from photo/plan analysis."""
    if not nutrition_findings:
        return []
    db = _load_json_dict(db_path)
    if not db:
        db = {
            "schema_version": 1,
            "last_updated": now_iso or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "description": "Database nutrizionale incrementale per 100g/100ml di prodotto.",
            "unit_equivalents_g": {},
            "items": {},
        }
    items = db.setdefault("items", {})
    added_or_updated: List[str] = []

    for entry in nutrition_findings:
        if not isinstance(entry, dict):
            continue
        label = str(entry.get("label") or entry.get("name") or "").strip()
        per100 = entry.get("per_100g")
        if not label or not isinstance(per100, dict):
            continue
        key = str(entry.get("key") or label).strip().lower()
        try:
            kcal = float(per100.get("kcal", 0))
            prot = float(per100.get("proteins_g", 0))
            carbs = float(per100.get("carbs_g", 0))
            fats = float(per100.get("fats_g", 0))
            fiber = float(per100.get("fiber_g", 0))
        except (TypeError, ValueError):
            continue
        source = str(entry.get("source") or "estimated_from_category").strip()
        aliases = [str(a).strip() for a in (entry.get("aliases") or [label]) if str(a).strip()]
        existing = items.get(key)
        if existing and existing.get("source") == "label_official" and source != "label_official":
            # Do not overwrite official label data with an estimate
            for alias in aliases:
                if alias not in existing.setdefault("aliases", []):
                    existing["aliases"].append(alias)
            continue
        items[key] = {
            "label": label,
            "source": source,
            "per_100g": {
                "kcal": int(round(kcal)) if kcal.is_integer() else round(kcal, 1),
                "proteins_g": round(prot, 1),
                "carbs_g": round(carbs, 1),
                "fats_g": round(fats, 1),
                "fiber_g": round(fiber, 1),
            },
            "aliases": aliases,
        }
        added_or_updated.append(label)

    if added_or_updated:
        db["last_updated"] = now_iso or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        db_path.parent.mkdir(parents=True, exist_ok=True)
        with open(db_path, "w", encoding="utf-8") as f:
            json.dump(db, f, indent=2, ensure_ascii=False)
            f.write("\n")
    return added_or_updated


def sync_dispensa_from_photos(
    dispensa_dir: Path = DEFAULT_DISPENSA_DIR,
    inventory_path: Path = INVENTORY_PATH,
    state_path: Path = DISPENSA_SYNC_STATE_PATH,
    api_key: Optional[str] = None,
    dry_run: bool = False,
) -> Dict[str, Any]:
    """Scans Dispensa for unprocessed photos, reconciles them against inventory.json via Gemini Vision, and tracks hashes."""
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    new_photos = scan_dispensa_photos(dispensa_dir=dispensa_dir, state_path=state_path)

    if not new_photos:
        logger.info("Dispensa photo check: no new photos found.")
        if not dry_run:
            state = load_dispensa_sync_state(state_path)
            state["last_checked"] = now_iso
            save_dispensa_sync_state(state, state_path)
        return {
            "checked": True,
            "new_photos": 0,
            "added_items": [],
            "updated_items": [],
            "error": None,
        }

    logger.info(
        f"Dispensa photo check: found {len(new_photos)} new photo(s): "
        f"{', '.join(p['filename'] for p in new_photos)}"
    )

    effective_key = resolve_gemini_api_key(api_key)
    if not effective_key:
        logger.warning("Skipping Dispensa photo analysis: GEMINI_API_KEY missing.")
        return {
            "checked": True,
            "new_photos": len(new_photos),
            "added_items": [],
            "updated_items": [],
            "error": "GEMINI_API_KEY missing",
        }

    inventory = load_inventory(inventory_path)
    try:
        from google import genai
        client = genai.Client(api_key=effective_key)

        try:
            from google.genai import types as genai_types
            has_part_bytes = hasattr(genai_types, "Part") and hasattr(genai_types.Part, "from_bytes")
        except Exception:
            genai_types = None
            has_part_bytes = False

        vision_prompt = (
            "Analizza le nuove foto della dispensa/frigo/freezer allegate e confrontale con "
            "l'inventario attuale qui sotto (src/data/inventory.json). "
            "REGOLA DI PRECEDENZA ASSOLUTA: le foto nuove rappresentano la realtà attuale e hanno sempre "
            "precedenza rispetto ai dati scritti nello storico. Stima le quantità rimanenti visibili, "
            "identifica marca/prodotto/formato precisi e segnalane lo stato. "
            "Distingui con precisione tra: "
            "1) 'already_present': prodotti nelle foto che corrispondono già a voci esistenti in inventory.json senza variazioni rilevanti; "
            "2) 'updated_items': prodotti già presenti in inventory.json la cui quantità o freschezza è cambiata nelle foto (es. da_smaltire, in_esaurimento, disponibile); "
            "3) 'added_items': prodotti visibili nelle foto che NON erano presenti in inventory.json e vanno aggiunti; "
            "4) 'removed_items': nomi esatti di prodotti di Frigorifero, Freezer o Dispensa presenti in inventory.json "
            "che NON compaiono nelle foto delle rispettive aree (assenza nelle foto nuove = prodotto finito/assente); "
            "5) 'nutrition_findings': eventuali tabelle nutrizionali per 100g/100ml leggibili sulle confezioni fotografate. "
            "Usa ESCLUSIVAMENTE questi section_id: 'frigorifero', 'freezer', 'dispensa', 'casa_detersivi', 'riservati'. "
            "Usa ESCLUSIVAMENTE questi status: 'disponibile', 'da_smaltire', 'in_esaurimento', 'riservato'. "
            "Restituisci SOLO JSON valido con schema: "
            "{\"already_present\": [\"...\"], "
            "\"updated_items\": [{\"existing_name\": \"...\", \"section_id\": \"...\", \"qty\": \"...\", \"status\": \"...\", \"notes\": \"...\"}], "
            "\"added_items\": [{\"name\": \"...\", \"section_id\": \"...\", \"qty\": \"...\", \"status\": \"...\", \"notes\": \"...\"}], "
            "\"removed_items\": [\"...\"], "
            "\"nutrition_findings\": [{\"name\": \"...\", \"source\": \"label_official\", \"per_100g\": {\"kcal\": 0, \"proteins_g\": 0, \"carbs_g\": 0, \"fats_g\": 0, \"fiber_g\": 0}}]}.\n\n"
            f"INVENTARIO ATTUALE:\n{json.dumps(inventory, ensure_ascii=False)}"
        )

        contents: List[Any] = [vision_prompt]
        for photo in new_photos:
            raw_bytes = Path(photo["path"]).read_bytes()
            mime_type, _ = mimetypes.guess_type(str(photo["path"]))
            mime_type = mime_type or "image/jpeg"
            if has_part_bytes:
                contents.append(genai_types.Part.from_bytes(data=raw_bytes, mime_type=mime_type))
            else:
                contents.append({"mime_type": mime_type, "data": raw_bytes})

        response = _call_gemini_with_fallback(
            client,
            contents,
            response_mime_type="application/json",
        )
        if not response or not getattr(response, "text", None):
            raise ValueError("Empty response from Gemini Vision")

        findings = _extract_json_payload(response.text)
        if not isinstance(findings, dict):
            raise ValueError("Gemini Vision response is not a JSON object")

        source_label = f"Sync automatico foto Dispensa ({len(new_photos)} foto)"
        max_photo_mtime = max(
            (str(p.get("file_mtime") or "") for p in new_photos),
            default="",
        ) or None
        updated_inv, added_items, updated_items = merge_photo_findings_into_inventory(
            inventory=inventory,
            findings=findings,
            now_iso=now_iso,
            source_label=source_label,
            latest_photo_mtime=max_photo_mtime,
        )

        if not dry_run:
            inventory_path.parent.mkdir(parents=True, exist_ok=True)
            with open(inventory_path, "w", encoding="utf-8") as f:
                json.dump(updated_inv, f, indent=2, ensure_ascii=False)

            nutrition_findings = findings.get("nutrition_findings", []) or []
            if nutrition_findings:
                update_nutrition_db_from_findings(
                    nutrition_findings,
                    db_path=NUTRITION_DB_PATH,
                    now_iso=now_iso,
                )

            state = load_dispensa_sync_state(state_path)
            state["last_checked"] = now_iso
            max_mtime = state.get("latest_photo_mtime")
            processed = state.setdefault("processed_photos", {})
            for photo in new_photos:
                p_mtime = photo.get("file_mtime")
                if p_mtime and (max_mtime is None or str(p_mtime) > str(max_mtime)):
                    max_mtime = p_mtime
                processed[photo["sha256"]] = {
                    "filename": photo["filename"],
                    "size_bytes": photo["size_bytes"],
                    "file_mtime": p_mtime,
                    "processed_at": now_iso,
                    "added_items": added_items,
                    "updated_items": updated_items,
                }
            if max_mtime:
                state["latest_photo_mtime"] = max_mtime
            save_dispensa_sync_state(state, state_path)

        logger.info(
            f"Dispensa sync completed: +{len(added_items)} added, {len(updated_items)} updated, "
            f"{len(findings.get('removed_items', []) or [])} removed."
        )
        return {
            "checked": True,
            "new_photos": len(new_photos),
            "added_items": added_items,
            "updated_items": updated_items,
            "removed_items": list(findings.get("removed_items", []) or []),
            "error": None,
        }
    except Exception as err:
        logger.warning(f"Dispensa photo sync failed (photos kept unprocessed for retry): {err}")
        return {
            "checked": True,
            "new_photos": len(new_photos),
            "added_items": [],
            "updated_items": [],
            "error": str(err),
        }


def reconcile_inventory_from_app_consumption(
    inventory_path: Path = INVENTORY_PATH,
    feedback_path: Path = MEAL_FEEDBACK_PATH,
    plan_path: Path = CURRENT_WEEK_PATH,
    api_key: Optional[str] = None,
    dry_run: bool = False,
) -> Dict[str, Any]:
    """
    When no new Dispensa photos are present, estimates remaining quantities by subtracting
    weekly eaten meals, consumed ingredients and meal notes recorded after inventory.last_updated,
    while respecting interactive manual depletions and manual_override effective dates.
    """
    inventory = load_inventory(inventory_path)
    feedback = _load_json_dict(feedback_path)
    if not inventory:
        return {"reconciled": False, "updated_items": [], "removed_items": []}

    inv_updated = str(inventory.get("last_updated") or "")
    eaten = (feedback.get("eaten_meals", {}) if isinstance(feedback, dict) else {}) or {}
    notes = (feedback.get("meal_notes", {}) if isinstance(feedback, dict) else {}) or {}
    consumed = (feedback.get("consumed_ingredients", {}) if isinstance(feedback, dict) else {}) or {}

    recent_eaten = [
        v for v in eaten.values()
        if isinstance(v, dict) and (not inv_updated or str(v.get("eaten_at") or "") > inv_updated)
    ]
    recent_notes = [
        v for v in notes.values()
        if isinstance(v, dict) and str(v.get("text") or "").strip()
        and (not inv_updated or str(v.get("updated_at") or "") > inv_updated)
    ]

    manually_depleted: List[Dict[str, str]] = []
    manual_overrides_info: List[Dict[str, str]] = []
    for sec in inventory.get("sections", []) or []:
        if not isinstance(sec, dict):
            continue
        sec_id = str(sec.get("id") or "")
        for item in sec.get("items", []) or []:
            if not isinstance(item, dict):
                continue
            mo = item.get("manual_override") if isinstance(item.get("manual_override"), dict) else None
            is_dep = bool(item.get("depleted") or (mo and mo.get("depleted")))
            if is_dep and sec_id in {"frigorifero", "freezer", "dispensa", "casa_detersivi"}:
                manually_depleted.append({"name": str(item.get("name") or ""), "section_id": sec_id})
            elif mo and not mo.get("depleted"):
                manual_overrides_info.append(
                    {
                        "name": str(item.get("name") or ""),
                        "section_id": sec_id,
                        "qty_text": str(mo.get("qty_text") or item.get("qty") or ""),
                        "effective_date": str(mo.get("effective_date") or ""),
                    }
                )

    if not recent_eaten and not recent_notes and not manually_depleted:
        return {"reconciled": False, "updated_items": [], "removed_items": []}

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    findings: Dict[str, Any] = {
        "updated_items": [],
        "added_items": [],
        "removed_items": list(manually_depleted),
    }
    effective_key = resolve_gemini_api_key(api_key)
    plan_data = _load_json_dict(plan_path)

    if effective_key and (recent_eaten or recent_notes):
        try:
            from google import genai
            client = genai.Client(api_key=effective_key)
            prompt = (
                "Non ci sono foto nuove in Dispensa. Aggiorna l'inventario partendo dallo storico attuale "
                "e sottraendo le quantità consumate stimate dai pasti mangiati, dagli ingredienti spuntati e dalle note "
                "registrate sull'app dopo l'ultimo aggiornamento inventario.\n"
                "REGOLA ANTI DOPPIO CONTEGGIO: per i prodotti già aggiornati manualmente in app (`manual_override`), "
                "parti dalla loro quantità `qty_text` e NON riscalare i pasti con `date <= effective_date` "
                "(a meno che siano esplicitamente in `extra_deducted_meals`). I prodotti segnati `depleted=true` "
                "devono restare in `removed_items`.\n"
                "Restituisci SOLO JSON valido con schema: "
                "{\"updated_items\": [{\"existing_name\": \"...\", \"section_id\": \"...\", \"qty\": \"...\", \"status\": \"...\", \"notes\": \"...\"}], "
                "\"removed_items\": [\"...\"]}.\n\n"
                f"INVENTARIO ATTUALE:\n{json.dumps(inventory, ensure_ascii=False)}\n\n"
                f"OVERRIDE MANUALI ATTIVI:\n{json.dumps(manual_overrides_info, ensure_ascii=False)}\n\n"
                f"PASTI MANGIATI RECENTI:\n{json.dumps(recent_eaten, ensure_ascii=False)}\n\n"
                f"INGREDIENTI CONSUMATI:\n{json.dumps(consumed, ensure_ascii=False)}\n\n"
                f"NOTE UTENTE RECENTI:\n{json.dumps(recent_notes, ensure_ascii=False)}\n\n"
                f"PIANO PASTI SETTIMANA:\n{json.dumps(plan_data.get('days', []), ensure_ascii=False)[:6000]}"
            )
            resp = _call_gemini_with_fallback(client, prompt, response_mime_type="application/json")
            if resp and getattr(resp, "text", None):
                parsed = _extract_json_payload(resp.text)
                if isinstance(parsed, dict):
                    findings["updated_items"] = parsed.get("updated_items", []) or []
                    existing_rem = list(manually_depleted)
                    for r in parsed.get("removed_items", []) or []:
                        existing_rem.append(r)
                    findings["removed_items"] = existing_rem
        except Exception as err:
            logger.warning(f"Gemini consumption reconciliation fallback to deterministic notes: {err}")

    # Deterministic fallback: process explicit depletion words in recent notes
    if not findings["updated_items"] and len(findings["removed_items"]) == len(manually_depleted):
        depletion_words = ("finito", "finita", "finiti", "finite", "esaurito", "esaurita", "non presenti")
        all_items = [
            (sec.get("id", "dispensa"), item.get("name", ""))
            for sec in inventory.get("sections", []) or []
            if sec.get("id") in {"frigorifero", "freezer", "dispensa"}
            for item in sec.get("items", []) or []
        ]
        for note in recent_notes:
            txt_low = str(note.get("text") or "").lower()
            if any(w in txt_low for w in depletion_words):
                for sec_id, item_name in all_items:
                    tokens = [t for t in item_name.lower().split() if len(t) >= 4]
                    if any(tok in txt_low for tok in tokens):
                        findings["removed_items"].append({"name": item_name, "section_id": sec_id})

    if not findings["updated_items"] and not findings["removed_items"]:
        return {"reconciled": False, "updated_items": [], "removed_items": []}

    updated_inv, _, updated_names = merge_photo_findings_into_inventory(
        inventory=inventory,
        findings=findings,
        now_iso=now_iso,
        source_label="Storico meno consumi settimanali app (nessuna nuova foto)",
    )
    if not dry_run:
        with open(inventory_path, "w", encoding="utf-8") as f:
            json.dump(updated_inv, f, indent=2, ensure_ascii=False)
    return {
        "reconciled": True,
        "updated_items": updated_names,
        "removed_items": list(findings.get("removed_items", [])),
    }


def format_inventory_by_priority(inventory: Dict[str, Any]) -> Dict[str, List[str]]:
    """Partitions inventory items into pantry-first priority buckets."""
    buckets: Dict[str, List[str]] = {
        "da_smaltire": [],
        "disponibile": [],
        "in_esaurimento": [],
        "riservati": [],
        "pending_deliveries": [],
    }

    for sec in inventory.get("sections", []) or []:
        if not isinstance(sec, dict):
            continue
        sec_id = str(sec.get("id") or "")
        for item in sec.get("items", []) or []:
            if not isinstance(item, dict):
                continue
            mo = item.get("manual_override") if isinstance(item.get("manual_override"), dict) else None
            if item.get("depleted") is True or (mo and mo.get("depleted") is True):
                continue
            name = str(item.get("name") or "").strip()
            if not name:
                continue
            qty = str((mo.get("qty_text") if mo else None) or item.get("qty") or "").strip()
            status = str((mo.get("status") if mo else None) or item.get("status") or "disponibile").strip()
            notes = str(item.get("notes") or "").strip()
            label = f"{name} ({qty}) [{sec_id}]" if qty else f"{name} [{sec_id}]"
            if notes:
                label += f" — {notes}"

            if sec_id == "riservati" or status == "riservato":
                buckets["riservati"].append(label)
            elif sec_id == "casa_detersivi":
                continue
            elif status == "da_smaltire":
                buckets["da_smaltire"].append(label)
            elif status == "in_esaurimento":
                buckets["in_esaurimento"].append(label)
            else:
                buckets["disponibile"].append(label)

    # Sort da_smaltire putting imminent expiries / open perishables first and stale/2025 warnings marked clearly
    def _expiry_sort_key(entry: str) -> Tuple[int, str]:
        low = entry.lower()
        if "verificare/scartare" in low or "scadut" in low or "2025" in low or "05/2026" in low:
            return (2, low)
        if "scad" in low or "apert" in low or "[frigorifero]" in low:
            return (0, low)
        return (1, low)

    buckets["da_smaltire"].sort(key=_expiry_sort_key)

    for delivery in inventory.get("pending_deliveries", []) or []:
        if not isinstance(delivery, dict):
            continue
        expected = delivery.get("expected_date", "")
        items = delivery.get("items", []) or []
        if items:
            buckets["pending_deliveries"].append(
                f"Consegna {expected}: {', '.join(str(x) for x in items[:15])}"
            )

    return buckets


def resolve_gemini_api_key(api_key: Optional[str] = None) -> Optional[str]:
    """Resolves Gemini API Key from args, environment, local .env, or Organizzatore cartelle config."""
    if api_key is not None:
        return api_key.strip() or None
    if os.environ.get("GEMINI_API_KEY"):
        return os.environ.get("GEMINI_API_KEY").strip()

    # Check .env in project root
    env_file = PROJECT_ROOT / ".env"
    if env_file.exists():
        try:
            for line in env_file.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if line.startswith("GEMINI_API_KEY="):
                    val = line.split("=", 1)[1].strip().strip('"').strip("'")
                    if val:
                        return val
        except Exception:
            pass

    # Check Organizzatore cartelle config
    organizer_dir = PROJECT_ROOT.parent / "Organizzatore cartelle"
    if organizer_dir.exists():
        try:
            sys.path.insert(0, str(organizer_dir))
            import config as org_config
            key = org_config.get_api_key()
            if key:
                return key
        except Exception:
            pass
        finally:
            if str(organizer_dir) in sys.path:
                sys.path.remove(str(organizer_dir))

    return None


def generate_weekly_plan(
    week_start: datetime,
    week_end: datetime,
    week_id: str,
    existing_plan_path: Path = CURRENT_WEEK_PATH,
    api_key: Optional[str] = None,
    inventory_path: Path = INVENTORY_PATH,
    preferences_path: Path = PREFERENCES_PATH,
    prices_path: Path = CATALOG_PRICES_PATH,
    feedback_path: Path = MEAL_FEEDBACK_PATH,
    allow_cli_fallback: bool = False,
) -> Dict[str, Any]:
    """
    Generates genuine weekly meal plan with 35 meals, 2063 kcal target, 14 protein slots,
    and Pizza Margherita free meal on Saturday dinner.
    Follows pantry-first priority (da_smaltire -> disponibile -> differential shopping)
    using Gemini API (with retry & fallback across Gemini 4/3.8/3.7/3.6) and local Antigravity CLI fallback.
    Falls back to verified Dr. Caglioni seasonal plan when all AI providers are unavailable.
    """
    logger.info(f"Generating weekly meal plan for week {week_id} ({week_start.strftime('%Y-%m-%d')} to {week_end.strftime('%Y-%m-%d')})...")

    # Load baseline authoritative structure
    baseline_plan = load_current_plan(existing_plan_path)
    if not baseline_plan:
        raise FileNotFoundError(f"Authoritative meal plan dataset not found at {existing_plan_path}")

    # Check for Gemini API Key
    effective_api_key = resolve_gemini_api_key(api_key)

    def _is_valid_generated_plan(parsed: Any) -> bool:
        return (
            isinstance(parsed, dict)
            and isinstance(parsed.get("days"), list)
            and len(parsed["days"]) == 7
            and all(
                isinstance(d, dict) and isinstance(d.get("meals"), dict) and len(d["meals"]) == 5
                for d in parsed["days"]
            )
        )

    gemini_plan = None
    prompt: Optional[str] = None
    if effective_api_key or allow_cli_fallback:
        inventory = load_inventory(inventory_path)
        priority_buckets = format_inventory_by_priority(inventory)
        preferences = load_preferences(preferences_path)
        catalog_prices = load_catalog_prices(prices_path)
        consumed_summary = load_recent_consumed_summary(feedback_path)
        active_disliked = load_active_disliked_combinations(
            feedback_path=feedback_path,
            reference_date=week_start,
        )

        disliked_clause = ""
        if active_disliked:
            combo_descriptions = "; ".join(
                f"{c.get('label', c.get('id'))} (esclusa fino al {c.get('retest_after')})"
                for c in active_disliked
            )
            disliked_clause = (
                f" COMBINAZIONI DA EVITARE (non escludere i singoli ingredienti separati, evita solo di abbinarli nello stesso piatto fino alla data indicata): {combo_descriptions}."
            )

        recent_notes = load_recent_meal_notes(feedback_path=feedback_path)
        notes_clause = ""
        if recent_notes:
            notes_clause = (
                " NOTE UTENTE SUI PASTI PRECEDENTI (usale per gestire dispensa, gusti, porzioni e sostituzioni): "
                + "; ".join(
                    f"[{n.get('date', '')} - {n.get('title', n.get('meal_id', ''))}]: {n.get('text', '').strip()}"
                    for n in recent_notes
                )
                + "."
            )

        da_smaltire_txt = "; ".join(priority_buckets["da_smaltire"]) or "nessuno"
        disponibile_txt = "; ".join(priority_buckets["disponibile"]) or "nessuno"
        in_esaurimento_txt = "; ".join(priority_buckets["in_esaurimento"]) or "nessuno"
        riservati_txt = "; ".join(priority_buckets["riservati"]) or "nessuno"

        eaten_titles = [
            f"{e.get('date', '')} {e.get('title', '')}".strip()
            for e in consumed_summary.get("eaten_meals", [])[-14:]
        ]
        consumed_txt = "; ".join(eaten_titles) or "nessun dato registrato"

        products_map = catalog_prices.get("products", {})
        price_samples = []
        if isinstance(products_map, dict):
            for prod_name, meta in list(products_map.items())[:40]:
                if isinstance(meta, dict) and meta.get("last_price_eur") is not None:
                    price_samples.append(f"{prod_name}: €{meta['last_price_eur']}")
        prices_txt = "; ".join(price_samples) or "listino non disponibile"

        davide_dislikes = ", ".join(
            preferences.get("profiles", {}).get("davide", {}).get("dislikes", [])
        ) or "merluzzo, nasello, fiocchi di latte, farro"
        cecilia_forbidden = "; ".join(
            preferences.get("profiles", {}).get("cecilia", {})
            .get("pregnancy_safety_rules", {})
            .get("forbidden", [])
        ) or "affettati crudi, pesce crudo/affumicato, formaggi non pastorizzati, uova/carni poco cotte"

        schema_example = {
            "week_id": week_id,
            "week_start": week_start.strftime("%Y-%m-%d"),
            "week_end": week_end.strftime("%Y-%m-%d"),
            "macro_target": DR_CAGLIONI_TARGET,
            "cart_summary": {
                "total_estimated_eur": 0.0,
                "items_count": 0,
                "cart_url": DEFAULT_ESSELUNGA_CART_URL,
                "last_updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "store": "Esselunga",
                "grouped_items": [
                    {
                        "category": "Frutta e Verdura",
                        "items": [{"name": "Nome esatto prodotto Esselunga", "qty": "500 g", "estimated_eur": 2.5}],
                    }
                ],
            },
            "days": [
                {
                    "id": f"sabato-{week_start.strftime('%Y-%m-%d')}",
                    "day_name": "Sabato",
                    "date": week_start.strftime("%Y-%m-%d"),
                    "daily_macros": {"kcal": 2063, "carbs_g": 251, "proteins_g": 112, "fats_g": 68},
                    "meals": {
                        "colazione": {
                            "id": "sabato-colazione",
                            "meal_type": "colazione",
                            "title": "...",
                            "category": "Colazione",
                            "kcal": 400,
                            "macros": {"carbs_g": 55, "proteins_g": 15, "fats_g": 10},
                            "ingredients": [{"name": "...", "qty": "150 g", "category": "dispensa"}],
                            "recipe_steps": ["..."],
                            "image_url": "/recipes/sabato_colazione.webp",
                        }
                    },
                }
            ],
        }

        prompt = (
            f"Genera il piano nutrizionale e ricette settimanali per la settimana {week_id} "
            f"dal {week_start.strftime('%d/%m/%Y')} al {week_end.strftime('%d/%m/%Y')} "
            "secondo la prescrizione del Dr. Caglioni: 2063 kcal/die, 112g proteine, 251g carboidrati, 68g grassi, 42g fibre. "
            "Rotazione proteica esatta su 14 pasti principali: 3 carne, 3 pesce, 2 uova, 2 legumi, 2 formaggi, 1 vegetale/tofu, 1 pasto libero (Pizza Margherita sabato sera). "
            "OGNI pranzo e cena (eccetto il pasto libero) deve includere una fonte proteica chiara e bilanciata.\n\n"
            "ORDINE OBBLIGATORIO DI PIANIFICAZIONE (DISPENSA & SCADENZE PRIMA DI TUTTO, SPESA SOLO IN ULTIMA SPIAGGIA):\n"
            f"1) DA SMALTIRE & SCADENZE IMMINENTI (priorità #1 assoluta, da consumare tra Sabato e Lunedì prima di qualsiasi acquisto; NON inserire nelle ricette voci marcate con scadenza superata/TMC 2025 o 'verificare/scartare'): {da_smaltire_txt}.\n"
            f"2) GIÀ DISPONIBILE IN CASA (priorità #2: costruisci l'intero menù spremendo queste scorte e rispettando rigorosamente le quantità reali rimaste, senza mai superare i grammi presenti in casa; Sabato colazione e Sabato pranzo DEVONO usare al 100% ingredienti già in casa): {disponibile_txt}.\n"
            f"3) INTEGRAZIONE & SPESA DIFFERENZIALE (SOLO ULTIMA SPIAGGIA — cart_summary.grouped_items): solo dopo aver massimizzato ciò che è in casa, inserisci in lista della spesa ESCLUSIVAMENTE ciò che manca fisicamente per coprire la settimana dietetica o ciò che è 'in_esaurimento' ({in_esaurimento_txt}) se serve nelle ricette. NON comprare doppioni di prodotti già presenti in casa.\n"
            f"4) RISERVATI (non usare mai nelle ricette): {riservati_txt}.\n\n"
            f"CONSUMI REALI SETTIMANA APPENA PASSATA: {consumed_txt}.\n"
            f"PREFERENZE & VINCOLI: escludi sempre per Davide [{davide_dislikes}]; regole gravidanza/toxo-negativa Cecilia [{cecilia_forbidden}]. "
            "Usa frutta e verdura rigorosamente di stagione in Italia e più locali possibile (es. mele del Trentino, agrumi e kiwi italiani, verdure invernali italiane). "
            "Usa esclusivamente nomi di prodotti precisi e univoci (mai opzioni generiche tipo A o B). "
            "Mantieni gli image_url coerenti con /recipes/<giorno>_<slot>.webp (es. sabato_pranzo.webp, domenica_cena.webp).\n"
            f"PREZZI NOTI ESSELUNGA (per nomi esatti e stime realistiche in cart_summary): {prices_txt}."
            f"{disliked_clause}{notes_clause}\n\n"
            "Restituisci esclusivamente JSON valido con esattamente 7 giorni (Sabato..Venerdì) e 5 pasti per giorno "
            "(colazione, pranzo, spuntino_pomeriggio, cena, dopocena), seguendo questo schema:\n"
            f"{json.dumps(schema_example, ensure_ascii=False)}"
        )

    if effective_api_key and prompt:
        try:
            logger.info(
                f"Attempting Gemini AI pantry-first recipe generation via google.genai "
                f"(models: {', '.join(DEFAULT_GEMINI_MODELS)})..."
            )
            from google import genai
            client = genai.Client(api_key=effective_api_key)

            response = _call_gemini_with_fallback(
                client,
                prompt,
                response_mime_type="application/json",
            )
            if response and response.text:
                parsed = _extract_json_payload(response.text)
                if _is_valid_generated_plan(parsed):
                    gemini_plan = parsed
                    logger.info("Gemini API generated valid 7-day pantry-first meal plan successfully.")
        except Exception as gemini_err:
            logger.warning(f"Gemini API generation note: {gemini_err}.")

    if gemini_plan is None and allow_cli_fallback and prompt:
        cli_text = _call_antigravity_cli_fallback(prompt)
        if cli_text:
            try:
                parsed_cli = _extract_json_payload(cli_text)
                if _is_valid_generated_plan(parsed_cli):
                    gemini_plan = parsed_cli
                    logger.info("Antigravity CLI fallback generated valid 7-day pantry-first meal plan successfully.")
            except Exception as cli_parse_err:
                logger.warning(f"Antigravity CLI fallback JSON parse failed: {cli_parse_err}")

    if gemini_plan is None:
        logger.warning("Proceeding with clinical seasonal baseline plan.")

    plan_to_use = gemini_plan if gemini_plan else baseline_plan

    # Update week metadata and dates dynamically
    updated_plan = json.loads(json.dumps(plan_to_use))
    updated_plan["week_id"] = week_id
    updated_plan["week_start"] = week_start.strftime("%Y-%m-%d")
    updated_plan["week_end"] = week_end.strftime("%Y-%m-%d")
    updated_plan["macro_target"] = DR_CAGLIONI_TARGET

    # Update daily dates
    for idx, day in enumerate(updated_plan.get("days", [])):
        day_date = week_start + timedelta(days=idx)
        day["date"] = day_date.strftime("%Y-%m-%d")

    # Recalculate meal and daily macros from nutrition_db.json when available
    try:
        from scripts.recalculate_macros import recalculate_plan_macros
        macro_report = recalculate_plan_macros(updated_plan)
        missing_ing = macro_report.get("missing_ingredients") or []
        if missing_ing and effective_api_key and gemini_plan is not None:
            try:
                from google import genai
                client = genai.Client(api_key=effective_api_key)
                nut_prompt = (
                    "Fornisci i valori nutrizionali medi per 100g (o stima di categoria se artigianale/non noto) "
                    "per i seguenti ingredienti. Restituisci SOLO JSON array con schema: "
                    "[{\"name\": \"...\", \"source\": \"estimated_from_category\", "
                    "\"per_100g\": {\"kcal\": 0, \"proteins_g\": 0, \"carbs_g\": 0, \"fats_g\": 0, \"fiber_g\": 0}}].\n"
                    f"INGREDIENTI: {json.dumps(missing_ing, ensure_ascii=False)}"
                )
                nut_resp = _call_gemini_with_fallback(client, nut_prompt, response_mime_type="application/json")
                if nut_resp and getattr(nut_resp, "text", None):
                    nut_payload = _extract_json_payload(nut_resp.text)
                    if isinstance(nut_payload, list):
                        added_nut = update_nutrition_db_from_findings(nut_payload, db_path=NUTRITION_DB_PATH)
                        if added_nut:
                            logger.info(f"Updated nutrition_db.json with {len(added_nut)} new ingredient(s): {added_nut}")
                            macro_report = recalculate_plan_macros(updated_plan)
                            missing_ing = macro_report.get("missing_ingredients") or []
            except Exception as nut_err:
                logger.warning(f"Auto nutrition_db enrichment skipped: {nut_err}")

        if missing_ing:
            logger.warning(f"Ingredients missing from nutrition_db.json: {missing_ing}")
        else:
            logger.info("Recalculated exact meal and daily macros from nutrition_db.json.")
    except Exception as macro_err:
        logger.warning(f"Macro recalculation skipped: {macro_err}")

    # Update cart summary timestamp
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    if "cart_summary" in updated_plan:
        updated_plan["cart_summary"]["last_updated"] = now_iso
        updated_plan["cart_summary"]["cart_url"] = DEFAULT_ESSELUNGA_CART_URL

    return updated_plan


def save_weekly_plan(plan: Dict[str, Any], output_path: Path = CURRENT_WEEK_PATH) -> None:
    """Writes the updated plan to current-week.json."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(plan, f, indent=2, ensure_ascii=False)
    logger.info(f"Saved weekly meal plan to {output_path}")


def _extract_key_date(key: str) -> Optional[str]:
    if "::" in key:
        prefix = key.split("::", 1)[0]
        if len(prefix) == 10 and prefix[4] == "-" and prefix[7] == "-":
            return prefix
    return None


def prune_feedback_for_new_week(
    week_start_str: str,
    feedback_path: Path = MEAL_FEEDBACK_PATH,
    dry_run: bool = False,
) -> bool:
    """
    Removes stale per-week UI tracking (`eaten_meals`, `consumed_ingredients`, `disliked_meal_ids`)
    from previous weeks (< week_start_str) while preserving `disliked_combinations` and `meal_notes`.
    Returns True if feedback was modified.
    """
    if not feedback_path.exists():
        return False
    try:
        with open(feedback_path, "r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception:
        return False
    if not isinstance(data, dict):
        return False

    changed = False

    old_eaten = data.get("eaten_meals", {})
    kept_meal_ids_current_week = set()
    if isinstance(old_eaten, dict):
        new_eaten: Dict[str, Any] = {}
        for k, v in old_eaten.items():
            rec_date = (v.get("date") if isinstance(v, dict) else None) or _extract_key_date(str(k)) or ""
            if rec_date >= week_start_str:
                new_eaten[k] = v
                if isinstance(v, dict) and v.get("meal_id"):
                    kept_meal_ids_current_week.add(str(v["meal_id"]))
            else:
                changed = True
        data["eaten_meals"] = new_eaten

    old_consumed = data.get("consumed_ingredients", {})
    if isinstance(old_consumed, dict):
        new_consumed: Dict[str, Any] = {}
        for k, v in old_consumed.items():
            key_date = _extract_key_date(str(k))
            if key_date is not None:
                if key_date >= week_start_str:
                    new_consumed[k] = v
                else:
                    changed = True
            elif str(k) in kept_meal_ids_current_week:
                new_consumed[k] = v
            else:
                changed = True
        data["consumed_ingredients"] = new_consumed

    combo_dates: Dict[str, str] = {}
    for c in data.get("disliked_combinations", []) or []:
        if isinstance(c, dict) and c.get("id"):
            combo_dates[str(c["id"])] = str(c.get("last_rejected_at") or "")[:10]

    old_disliked_ids = data.get("disliked_meal_ids", {})
    if isinstance(old_disliked_ids, dict):
        new_disliked_ids: Dict[str, Any] = {}
        for k, combo_id in old_disliked_ids.items():
            key_date = _extract_key_date(str(k))
            if key_date is not None:
                if key_date >= week_start_str:
                    new_disliked_ids[k] = combo_id
                else:
                    changed = True
            elif combo_dates.get(str(combo_id), "") >= week_start_str:
                new_disliked_ids[k] = combo_id
            else:
                changed = True
        data["disliked_meal_ids"] = new_disliked_ids

    if changed and not dry_run:
        data["last_updated"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        with open(feedback_path, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)
            f.write("\n")
        logger.info(f"Pruned stale per-week meal feedback prior to {week_start_str}.")

    return changed


def ensure_recipe_images(plan: Dict[str, Any], recipes_dir: Path = RECIPES_DIR) -> bool:
    """Verifies and ensures all referenced high-resolution WebP dish images are present."""
    logger.info(f"Verifying recipe image assets in {recipes_dir}...")
    recipes_dir.mkdir(parents=True, exist_ok=True)

    # Collect referenced images
    referenced_images = set()
    for day in plan.get("days", []):
        for meal in day.get("meals", {}).values():
            url = meal.get("image_url", "")
            if url.startswith("/recipes/"):
                fname = url.replace("/recipes/", "")
                referenced_images.add(fname)

    missing = []
    for fname in referenced_images:
        target = recipes_dir / fname
        if not target.exists() or target.stat().st_size == 0:
            missing.append(fname)

    if missing:
        logger.info(f"Missing {len(missing)} dish images ({', '.join(missing)}). Invoking generate_dish_images.py...")
        try:
            res = subprocess.run(
                [sys.executable, str(IMAGE_GENERATOR_SCRIPT)],
                cwd=str(PROJECT_ROOT),
                capture_output=True,
                text=True,
                check=False
            )
            if res.returncode == 0:
                logger.info("Image generation pipeline executed successfully.")
            else:
                logger.warning(f"Image generator returned non-zero code {res.returncode}: {res.stderr}")
        except Exception as img_err:
            logger.error(f"Error invoking image generator: {img_err}")

    # Re-verify
    still_missing = [f for f in referenced_images if not (recipes_dir / f).exists()]
    if still_missing:
        logger.warning(f"Note: Some recipe images could not be generated: {still_missing}")
        return False

    logger.info(f"All {len(referenced_images)} referenced recipe photographs verified on disk.")
    return True


def run_cart_population(
    cart_filler_script: Path = CART_FILLER_SCRIPT,
    dry_run: bool = False,
    test_item: Optional[str] = None
) -> Tuple[int, str]:
    """
    Invokes scripts/esselunga_cart_filler.py to populate Esselunga shopping cart.
    Adheres strictly to the 3-layer NO-CHECKOUT safety guardrails.
    Returns: (exit_code, output_text)
    """
    logger.info("Invoking Esselunga cart population script...")
    cmd = [sys.executable, str(cart_filler_script)]
    if dry_run:
        cmd.append("--dry-run")
    if test_item:
        cmd.extend(["--test-item", test_item])

    try:
        proc = subprocess.run(
            cmd,
            cwd=str(PROJECT_ROOT),
            capture_output=True,
            text=True,
            timeout=300,
            check=False
        )
        stdout = proc.stdout.strip()
        stderr = proc.stderr.strip()
        output = stdout + ("\n" + stderr if stderr else "")
        logger.info(f"Cart filler process exited with code {proc.returncode}.")
        return proc.returncode, output
    except subprocess.TimeoutExpired:
        logger.error("Cart filler process timed out after 300 seconds.")
        return 1, "Cart filler execution timed out."
    except Exception as e:
        logger.error(f"Error executing cart filler: {e}")
        return 1, str(e)


def format_telegram_alert(
    plan: Dict[str, Any],
    session_expired: bool = False,
    custom_notes: Optional[str] = None,
    vercel_url: str = DEFAULT_VERCEL_URL
) -> str:
    """
    Formats the rich HTML Telegram summary message matching Contract 3.
    Includes week dates, total items added, estimated spend, kcal target,
    live Vercel dashboard URL, and Esselunga cart review CTA.
    """
    week_start = plan.get("week_start", "")
    week_end = plan.get("week_end", "")
    cart = plan.get("cart_summary", {})
    items_count = cart.get("items_count", 39)
    estimated_eur = cart.get("total_estimated_eur", 0.0)
    macro = plan.get("macro_target", DR_CAGLIONI_TARGET)
    kcal = macro.get("kcal", 2063)
    proteins = macro.get("proteins_g", 112)

    total_meals = sum(len(d.get("meals", {})) for d in plan.get("days", [])) or 35

    lines = [
        f"📋 <b>Lista della Spesa &amp; Menù — Settimana {week_start} al {week_end}</b>\n",
        f"📦 Articoli in lista: <b>{items_count}</b>",
        f"💰 Spesa stimata: <b>{estimated_eur:.2f} €</b>",
        f"🥗 Menù nutrizionale: <b>{kcal} kcal/die</b> ({proteins}g proteine — Dr. Caglioni)",
        f"🍽️ Totale pasti settimanali: <b>{total_meals} pasti bilanciati</b>\n"
    ]

    if session_expired:
        lines.append("⚠️ <b>Sessione Esselunga scaduta</b>: accedi una volta su Chrome e rilancia lo script\n")

    if custom_notes:
        lines.append(f"ℹ️ <i>{custom_notes}</i>\n")

    lines.append(f"🌐 Dashboard &amp; Lista Spesa: <a href=\"{vercel_url}\">Apri Menù, Ricette e Lista</a>")
    lines.append(f"🛒 Esselunga: <a href=\"{DEFAULT_ESSELUNGA_CART_URL}\">Apri spesaonline.esselunga.it</a>")

    return "\n".join(lines)


def dispatch_telegram_alert(
    html_message: str,
    alert_script: Path = DEFAULT_ALERT_SCRIPT
) -> bool:
    """Dispatches the rich HTML alert to Telegram via send_alert.py."""
    if not alert_script.exists():
        logger.error(f"send_alert.py not found at {alert_script}")
        return False

    logger.info("Dispatching Telegram notification via send_alert.py...")
    try:
        res = subprocess.run(
            [sys.executable, str(alert_script), html_message],
            capture_output=True,
            text=True,
            timeout=30,
            check=False
        )
        if res.returncode == 0:
            logger.info("Telegram notification successfully delivered.")
            return True
        else:
            logger.error(f"send_alert.py failed with code {res.returncode}: {res.stderr or res.stdout}")
            return False
    except Exception as e:
        logger.error(f"Exception dispatching Telegram alert: {e}")
        return False


def git_commit_and_push(
    week_id: str,
    repo_dir: Path = PROJECT_ROOT,
    dry_run: bool = False
) -> bool:
    """
    Implements Git-as-CMS automated synchronization:
    Staged files: src/data/current-week.json, src/data/inventory.json, src/data/dispensa_sync_state.json, public/recipes/
    Commit message: chore(meal-plan): update week [week_id]
    Pushes to origin main to trigger continuous deployment on Vercel.
    """
    logger.info("Checking Git repository status for updates...")
    tracked_paths = [
        "src/data/current-week.json",
        "src/data/inventory.json",
        "src/data/meal-feedback.json",
        "src/data/dispensa_sync_state.json",
        "public/recipes/",
    ]

    try:
        # Check if git is available
        status = subprocess.run(
            ["git", "status", "--porcelain", *tracked_paths],
            cwd=str(repo_dir),
            capture_output=True,
            text=True,
            check=False
        )

        if not status.stdout.strip():
            logger.info("No modifications detected in plan, inventory, dispensa state, or recipe images. Git push skipped.")
            return True

        logger.info(f"Detected changes:\n{status.stdout.strip()}")

        if dry_run:
            logger.info(f"[DRY-RUN] Git-as-CMS commit and push simulated for week {week_id}.")
            return True

        # Stage files
        subprocess.run(
            ["git", "add", *tracked_paths],
            cwd=str(repo_dir),
            check=True
        )

        # Commit
        commit_msg = f"chore(meal-plan): update week {week_id}"
        subprocess.run(
            ["git", "commit", "-m", commit_msg],
            cwd=str(repo_dir),
            check=True
        )
        logger.info(f"Committed changes with message: '{commit_msg}'")

        # Push
        push_res = subprocess.run(
            ["git", "push", "origin", "main"],
            cwd=str(repo_dir),
            capture_output=True,
            text=True,
            check=False
        )

        if push_res.returncode == 0:
            logger.info("Successfully pushed updates to GitHub origin/main. Vercel deployment triggered.")
            return True
        else:
            logger.warning(f"Git push returned code {push_res.returncode}: {push_res.stderr}. Changes committed locally.")
            return False

    except subprocess.CalledProcessError as e:
        logger.error(f"Git command failed: {e}")
        return False
    except Exception as e:
        logger.error(f"Unexpected error during Git synchronization: {e}")
        return False


def run_orchestration_cycle(
    dry_run: bool = False,
    skip_cart: bool = True,
    test_alert: bool = False,
    force_send_alert: bool = False,
    reference_date: Optional[datetime] = None,
    vercel_url: str = DEFAULT_VERCEL_URL
) -> int:
    """Executes the complete Saturday weekly orchestration cycle."""
    setup_logging()
    logger.info("=" * 70)
    logger.info("  MEAL PLANNER DASHBOARD — SATURDAY WEEKLY ORCHESTRATOR")
    logger.info("=" * 70)
    logger.info(f"Execution Mode : {'DRY-RUN (Safe Simulation)' if dry_run else 'LIVE PRODUCTION'}")
    logger.info(f"Skip Cart      : {skip_cart}")
    logger.info(f"Test Alert     : {test_alert}")
    logger.info(f"Dashboard URL  : {vercel_url}")
    logger.info("-" * 70)

    # 1. Calculate week dates
    week_start, week_end, week_id = calculate_week_window(reference_date)
    logger.info(f"Target Plan Week: {week_id} ({week_start.strftime('%Y-%m-%d')} to {week_end.strftime('%Y-%m-%d')})")

    # If --test-alert requested: format alert with current plan and dispatch immediately
    if test_alert:
        current_plan = load_current_plan()
        if not current_plan:
            current_plan = generate_weekly_plan(week_start, week_end, week_id)
        alert_html = format_telegram_alert(current_plan, vercel_url=vercel_url)
        logger.info("Sending test alert to Telegram...")
        success = dispatch_telegram_alert(alert_html)
        if success:
            logger.info("Test alert delivered successfully.")
            return 0
        else:
            logger.error("Failed to deliver test alert.")
            return 1

    # 1b. Sync latest remote feedback/notes & check Dispensa for new photos
    git_pull_latest(dry_run=dry_run)
    dispensa_report = sync_dispensa_from_photos(dry_run=dry_run)
    consumption_report: Dict[str, Any] = {"reconciled": False, "updated_items": [], "removed_items": []}
    if dispensa_report.get("new_photos", 0) == 0:
        consumption_report = reconcile_inventory_from_app_consumption(dry_run=dry_run)

    # 2. Generate and validate weekly meal plan (pantry-first)
    plan = generate_weekly_plan(
        week_start,
        week_end,
        week_id,
        allow_cli_fallback=not dry_run,
    )

    # 3. Ensure recipe WebP dish images
    ensure_recipe_images(plan)

    # 4. Save updated current-week.json & prune previous-week UI checkboxes
    if not dry_run:
        save_weekly_plan(plan)
        prune_feedback_for_new_week(week_start.strftime("%Y-%m-%d"), dry_run=False)
    else:
        logger.info("[DRY-RUN] current-week.json write simulated.")

    # 5. Populate Esselunga shopping cart
    session_expired = False
    note_parts: List[str] = []
    if dispensa_report.get("new_photos", 0) > 0:
        if dispensa_report.get("error"):
            note_parts.append(f"Avviso sync foto Dispensa: {dispensa_report['error']}")
        else:
            note_parts.append(
                f"Dispensa aggiornata da {dispensa_report['new_photos']} nuove foto "
                f"(+{len(dispensa_report.get('added_items', []))} nuovi, "
                f"{len(dispensa_report.get('updated_items', []))} aggiornati, "
                f"-{len(dispensa_report.get('removed_items', []))} rimossi)"
            )
    elif consumption_report.get("reconciled"):
        note_parts.append(
            f"Dispensa aggiornata da storico e consumi app "
            f"({len(consumption_report.get('updated_items', []))} aggiornati, "
            f"-{len(consumption_report.get('removed_items', []))} esauriti)"
        )

    if not skip_cart:
        exit_code, cart_output = run_cart_population(dry_run=dry_run)
        if exit_code == 2:
            session_expired = True
            logger.warning("Esselunga session expired. Alert will instruct manual Chrome login.")
        elif exit_code != 0:
            note_parts.append(f"Avviso carrello Esselunga: codice uscita {exit_code}")
    else:
        logger.info("Skipping Esselunga cart population as requested (--skip-cart).")

    custom_notes = " • ".join(note_parts) if note_parts else None

    # 6. Commit and push to GitHub (Git-as-CMS)
    git_commit_and_push(week_id, dry_run=dry_run)

    # 7. Dispatch rich HTML Telegram alert
    alert_html = format_telegram_alert(
        plan=plan,
        session_expired=session_expired,
        custom_notes=custom_notes,
        vercel_url=vercel_url
    )

    if dry_run and not force_send_alert:
        logger.info("[DRY-RUN] Formatted Telegram notification generated and verified:")
        print("\n" + "-" * 50)
        print(alert_html)
        print("-" * 50 + "\n")
    else:
        dispatch_telegram_alert(alert_html)

    logger.info("Weekly orchestration cycle completed successfully.")
    return 0


def main():
    parser = argparse.ArgumentParser(
        description="Meal Planner Dashboard — Saturday Morning Weekly Orchestrator"
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Runs full pipeline without pushing to git or calling external APIs destructively"
    )
    parser.add_argument(
        "--skip-cart",
        action="store_true",
        default=True,
        help="Generates recipes and sends alert without running Playwright cart automation (default: True)"
    )
    parser.add_argument(
        "--test-alert",
        action="store_true",
        help="Sends a test alert via send_alert.py and exits immediately"
    )
    parser.add_argument(
        "--send-alert",
        action="store_true",
        help="Force send Telegram notification even in --dry-run mode"
    )
    parser.add_argument(
        "--date",
        type=str,
        default=None,
        help="Reference date for week window calculation (format: YYYY-MM-DD)"
    )

    args = parser.parse_args()

    ref_date = None
    if args.date:
        ref_date = datetime.strptime(args.date, "%Y-%m-%d")

    exit_code = run_orchestration_cycle(
        dry_run=args.dry_run,
        skip_cart=args.skip_cart,
        test_alert=args.test_alert,
        force_send_alert=args.send_alert,
        reference_date=ref_date
    )
    sys.exit(exit_code)


if __name__ == "__main__":
    main()
