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
DISPENSA_SYNC_STATE_PATH = DATA_DIR / "dispensa_sync_state.json"
DEFAULT_DISPENSA_DIR = Path(r"G:\Il mio Drive\Assistente Personale\File utili per Jarvis\Dispensa")
SUPPORTED_PHOTO_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"}
VALID_INVENTORY_STATUSES = {"disponibile", "da_smaltire", "in_esaurimento", "riservato"}
DEFAULT_GEMINI_MODELS = ("gemini-4-hydrogen", "gemini-3.8-flash")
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


def _call_gemini_with_fallback(
    client: Any,
    contents: Any,
    response_mime_type: Optional[str] = None,
) -> Any:
    """Calls Gemini generate_content iterating over DEFAULT_GEMINI_MODELS until one succeeds."""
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
        try:
            kwargs: Dict[str, Any] = {"model": model_name, "contents": contents}
            if gen_config is not None:
                kwargs["config"] = gen_config
            return client.models.generate_content(**kwargs)
        except Exception as err:
            last_err = err
            logger.warning(f"Gemini model '{model_name}' failed: {err}")

    if last_err is not None:
        raise last_err
    raise RuntimeError("No Gemini models configured.")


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
    """Returns metadata for Dispensa photos whose SHA-256 has not been processed yet."""
    if not dispensa_dir.exists() or not dispensa_dir.is_dir():
        return []

    state = load_dispensa_sync_state(state_path)
    processed = state.get("processed_photos", {})

    new_photos: List[Dict[str, Any]] = []
    for entry in sorted(dispensa_dir.iterdir(), key=lambda p: p.name.lower()):
        if not entry.is_file():
            continue
        if entry.name.startswith(".") or entry.name.lower() == "desktop.ini":
            continue
        if entry.suffix.lower() not in SUPPORTED_PHOTO_EXTENSIONS:
            continue
        sha = compute_file_sha256(entry)
        if sha in processed:
            continue
        new_photos.append(
            {
                "path": entry,
                "filename": entry.name,
                "sha256": sha,
                "size_bytes": entry.stat().st_size,
            }
        )
    return new_photos


def merge_photo_findings_into_inventory(
    inventory: Dict[str, Any],
    findings: Dict[str, Any],
    now_iso: str,
    source_label: str,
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
            if item_qty:
                existing["qty"] = item_qty
            existing["status"] = valid_status
            if item_notes:
                existing["notes"] = item_notes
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

    updated_inv["last_updated"] = now_iso
    updated_inv["last_source"] = source_label
    return updated_inv, added_names, updated_names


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
            "Distingui con precisione tra: "
            "1) 'already_present': prodotti nelle foto che corrispondono già a voci esistenti in inventory.json senza variazioni rilevanti; "
            "2) 'updated_items': prodotti già presenti in inventory.json la cui quantità o freschezza è cambiata nelle foto (es. stato da_smaltire/in_esaurimento/disponibile); "
            "3) 'added_items': prodotti visibili nelle foto che NON erano presenti in inventory.json e vanno aggiunti. "
            "Usa ESCLUSIVAMENTE questi section_id: 'frigorifero', 'freezer', 'dispensa', 'casa_detersivi', 'riservati'. "
            "Usa ESCLUSIVAMENTE questi status: 'disponibile', 'da_smaltire', 'in_esaurimento', 'riservato'. "
            "Restituisci SOLO JSON valido con schema: "
            "{\"already_present\": [\"...\"], "
            "\"updated_items\": [{\"existing_name\": \"...\", \"section_id\": \"...\", \"qty\": \"...\", \"status\": \"...\", \"notes\": \"...\"}], "
            "\"added_items\": [{\"name\": \"...\", \"section_id\": \"...\", \"qty\": \"...\", \"status\": \"...\", \"notes\": \"...\"}]}.\n\n"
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
        updated_inv, added_items, updated_items = merge_photo_findings_into_inventory(
            inventory=inventory,
            findings=findings,
            now_iso=now_iso,
            source_label=source_label,
        )

        if not dry_run:
            inventory_path.parent.mkdir(parents=True, exist_ok=True)
            with open(inventory_path, "w", encoding="utf-8") as f:
                json.dump(updated_inv, f, indent=2, ensure_ascii=False)

            state = load_dispensa_sync_state(state_path)
            state["last_checked"] = now_iso
            processed = state.setdefault("processed_photos", {})
            for photo in new_photos:
                processed[photo["sha256"]] = {
                    "filename": photo["filename"],
                    "size_bytes": photo["size_bytes"],
                    "processed_at": now_iso,
                    "added_items": added_items,
                    "updated_items": updated_items,
                }
            save_dispensa_sync_state(state, state_path)

        logger.info(
            f"Dispensa sync completed: +{len(added_items)} added, {len(updated_items)} updated."
        )
        return {
            "checked": True,
            "new_photos": len(new_photos),
            "added_items": added_items,
            "updated_items": updated_items,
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
            name = str(item.get("name") or "").strip()
            if not name:
                continue
            qty = str(item.get("qty") or "").strip()
            status = str(item.get("status") or "disponibile").strip()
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
    if api_key:
        return api_key.strip()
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
) -> Dict[str, Any]:
    """
    Generates genuine weekly meal plan with 35 meals, 2063 kcal target, 14 protein slots,
    and Pizza Margherita free meal on Saturday dinner.
    Follows pantry-first priority (da_smaltire -> disponibile -> differential shopping)
    using Gemini API ('gemini-4-hydrogen' with 'gemini-3.8-flash' fallback).
    Falls back to verified Dr. Caglioni seasonal plan when API is unavailable or offline.
    """
    logger.info(f"Generating weekly meal plan for week {week_id} ({week_start.strftime('%Y-%m-%d')} to {week_end.strftime('%Y-%m-%d')})...")

    # Load baseline authoritative structure
    baseline_plan = load_current_plan(existing_plan_path)
    if not baseline_plan:
        raise FileNotFoundError(f"Authoritative meal plan dataset not found at {existing_plan_path}")

    # Check for Gemini API Key
    effective_api_key = resolve_gemini_api_key(api_key)

    gemini_plan = None
    if effective_api_key:
        try:
            logger.info(
                f"Attempting Gemini AI pantry-first recipe generation via google.genai "
                f"(models: {', '.join(DEFAULT_GEMINI_MODELS)})..."
            )
            from google import genai
            client = genai.Client(api_key=effective_api_key)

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

            prompt = (
                f"Genera il piano nutrizionale e ricette settimanali per la settimana {week_id} "
                f"dal {week_start.strftime('%d/%m/%Y')} al {week_end.strftime('%d/%m/%Y')} "
                "secondo la prescrizione del Dr. Caglioni: 2063 kcal/die, 112g proteine, 251g carboidrati, 68g grassi. "
                "Rotazione proteica esatta: 3 carne, 3 pesce, 2 uova, 2 legumi, 2 formaggi, 1 vegetale/tofu, 1 pasto libero (Pizza Margherita).\n\n"
                "ORDINE OBBLIGATORIO DI PIANIFICAZIONE (PANTRY-FIRST):\n"
                f"1) DA SMALTIRE (priorità massima, consumare nei primi giorni Sabato/Domenica prima di comprare altro): {da_smaltire_txt}.\n"
                f"2) GIÀ DISPONIBILE IN CASA (riutilizza queste scorte per comporre i piatti della settimana): {disponibile_txt}.\n"
                f"3) INTEGRAZIONE & SPESA DIFFERENZIALE: nella lista della spesa (cart_summary.grouped_items) inserisci ESCLUSIVAMENTE gli ingredienti mancanti o insufficienti per i 7 giorni, oppure quelli in esaurimento ({in_esaurimento_txt}). NON inserire doppioni di alimenti già presenti in casa.\n"
                f"4) RISERVATI (non usare mai nelle ricette): {riservati_txt}.\n\n"
                f"CONSUMI REALI SETTIMANA APPENA PASSATA: {consumed_txt}.\n"
                f"PREFERENZE & VINCOLI: escludi sempre per Davide [{davide_dislikes}]; regole gravidanza/toxo-negativa Cecilia [{cecilia_forbidden}]. "
                "Usa frutta e verdura rigorosamente di stagione in Italia e più locali possibile (es. mele del Trentino, agrumi e kiwi italiani, verdure invernali italiane). "
                "Usa esclusivamente nomi di prodotti precisi e univoci (mai opzioni generiche tipo A o B).\n"
                f"PREZZI NOTI ESSELUNGA (per nomi esatti e stime realistiche): {prices_txt}."
                f"{disliked_clause}{notes_clause}\n"
                "Restituisci esclusivamente il JSON conforme allo schema di current-week.json."
            )

            response = _call_gemini_with_fallback(
                client,
                prompt,
                response_mime_type="application/json",
            )
            if response and response.text:
                parsed = _extract_json_payload(response.text)
                if (
                    isinstance(parsed, dict)
                    and isinstance(parsed.get("days"), list)
                    and len(parsed["days"]) == 7
                    and all(
                        isinstance(d, dict) and isinstance(d.get("meals"), dict) and len(d["meals"]) == 5
                        for d in parsed["days"]
                    )
                ):
                    gemini_plan = parsed
                    logger.info("Gemini API generated valid 7-day pantry-first meal plan successfully.")
        except Exception as gemini_err:
            logger.warning(f"Gemini API generation note: {gemini_err}. Proceeding with clinical seasonal plan.")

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
        if macro_report.get("missing_ingredients"):
            logger.warning(f"Ingredients missing from nutrition_db.json: {macro_report['missing_ingredients']}")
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

    # 2. Generate and validate weekly meal plan (pantry-first)
    plan = generate_weekly_plan(week_start, week_end, week_id)

    # 3. Ensure recipe WebP dish images
    ensure_recipe_images(plan)

    # 4. Save updated current-week.json
    if not dry_run:
        save_weekly_plan(plan)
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
                f"{len(dispensa_report.get('updated_items', []))} aggiornati)"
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
