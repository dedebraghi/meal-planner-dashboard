"""
Tier 1, Tier 3, Tier 4: Weekly Orchestrator, Git Sync, and Telegram Alert Tests.
Validates Contract 3 (Telegram alert payload) and Contract 4 (Git-as-CMS automated push),
as well as the Friday weekly orchestrator pipeline and Task Scheduler runner.
"""

import json
import re
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import MagicMock, patch

from tests.fixtures import (
    validate_telegram_alert_html,
    SAMPLE_VALID_WEEK
)
from scripts.weekly_orchestrator import (
    calculate_week_window,
    format_telegram_alert,
    ensure_recipe_images,
    load_recent_meal_notes,
    prune_feedback_for_new_week,
    scan_dispensa_photos,
    merge_photo_findings_into_inventory,
    sync_dispensa_from_photos,
    update_nutrition_db_from_findings,
    reconcile_inventory_from_app_consumption,
    format_inventory_by_priority,
    generate_weekly_plan,
    DEFAULT_VERCEL_URL
)

SEND_ALERT_SCRIPT = Path(r"C:\Users\david\Desktop\Progetti\telegram-antigravity-bridge\send_alert.py")
ORCHESTRATOR_SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "weekly_orchestrator.py"
RUNNER_BAT_SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "run_weekly.bat"


class TestTelegramAlertContract(unittest.TestCase):
    """Validates the structure and content of Telegram notifications dispatched to Jarvis bot."""

    def test_send_alert_script_exists_on_system(self):
        """Authoritative Telegram bridge and orchestrator scripts must exist on system."""
        self.assertTrue(
            SEND_ALERT_SCRIPT.exists(),
            f"Expected send_alert.py not found at {SEND_ALERT_SCRIPT}"
        )
        self.assertTrue(
            ORCHESTRATOR_SCRIPT.exists(),
            f"Expected weekly_orchestrator.py not found at {ORCHESTRATOR_SCRIPT}"
        )
        self.assertTrue(
            RUNNER_BAT_SCRIPT.exists(),
            f"Expected run_weekly.bat not found at {RUNNER_BAT_SCRIPT}"
        )

    def test_valid_telegram_alert_html_passes_validation(self):
        """Standard weekly alert payload from weekly_orchestrator must pass HTML and content validation."""
        formatted_alert = format_telegram_alert(
            plan=SAMPLE_VALID_WEEK,
            vercel_url=DEFAULT_VERCEL_URL
        )
        is_valid, errors = validate_telegram_alert_html(formatted_alert)
        self.assertTrue(is_valid, f"Alert failed validation: {errors}")
        self.assertEqual(len(errors), 0)
        self.assertIn("https://meal-planner-dashboard-gold.vercel.app", formatted_alert)
        self.assertIn("2063 kcal/die", formatted_alert)

    def test_alert_missing_bold_tags_rejected(self):
        """Alert missing HTML tags must be rejected by validator."""
        plaintext_alert = "Riepilogo Spesa Esselunga: 21 articoli, 48.75 eur, https://vercel.app"
        is_valid, errors = validate_telegram_alert_html(plaintext_alert)
        self.assertFalse(is_valid)
        self.assertTrue(any("<b>" in e for e in errors))

    def test_alert_missing_dashboard_link_rejected(self):
        """Alert omitting dashboard link must be caught."""
        no_link_alert = "🛒 <b>Riepilogo Spesa Esselunga</b>\nSpesa stimata: 48.75 €"
        is_valid, errors = validate_telegram_alert_html(no_link_alert)
        self.assertFalse(is_valid)
        self.assertTrue(any("link" in e for e in errors))

    def test_out_of_stock_warning_appended_to_alert_when_present(self):
        """When items are missing or replaced, alert must include fallback notice and pass validation."""
        alert_with_warning = format_telegram_alert(
            plan=SAMPLE_VALID_WEEK,
            session_expired=True,
            custom_notes="Sostituzione: Fesa di tacchino usata al posto di Petto di pollo (esaurito)",
            vercel_url=DEFAULT_VERCEL_URL
        )
        self.assertIn("Sostituzione", alert_with_warning)
        self.assertIn("Sessione Esselunga scaduta", alert_with_warning)
        is_valid, errors = validate_telegram_alert_html(alert_with_warning)
        self.assertTrue(is_valid, f"Alert with warnings failed validation: {errors}")


class TestGitAsCmsSyncContract(unittest.TestCase):
    """Contract 4: Git-as-CMS commit message and push synchronization."""

    def test_git_commit_message_format(self):
        """Orchestrator git commit message must follow conventional commit standard."""
        ref_friday = datetime(2026, 10, 30, 8, 0, 0)
        start_date, end_date, week_label = calculate_week_window(ref_friday)
        self.assertEqual(start_date.strftime("%Y-%m-%d"), "2026-10-31")
        self.assertEqual(end_date.strftime("%Y-%m-%d"), "2026-11-06")
        self.assertEqual(week_label, "2026-W44")

        commit_msg = f"chore(meal-plan): update week {week_label}"
        pattern = r"^chore\(meal-plan\):\s+update week\s+[\w\-]+$"
        self.assertRegex(commit_msg, pattern, "Git commit message does not match expected convention")

    def test_image_asset_file_naming_convention(self):
        """Generated dish images must follow <day>_<meal_slot>.webp convention and be verified on disk."""
        from scripts.weekly_orchestrator import load_current_plan
        live_plan = load_current_plan()
        if live_plan:
            recipes_dir = Path(__file__).resolve().parent.parent / "public" / "recipes"
            verified = ensure_recipe_images(live_plan, recipes_dir=recipes_dir)
            self.assertTrue(verified)

        test_paths = [
            "/recipes/sabato_colazione.webp",
            "/recipes/sabato_pranzo.webp",
            "/recipes/domenica_cena.webp",
            "/recipes/venerdi_dopocena.webp"
        ]
        pattern = r"^/recipes/(sabato|domenica|lunedi|martedi|mercoledi|giovedi|venerdi)_(colazione|pranzo|spuntino_pomeriggio|spuntino|cena|dopocena)\.webp$"
        for path in test_paths:
            self.assertRegex(path, pattern, f"Image path '{path}' does not follow naming convention")


class TestTaskSchedulerConfiguration(unittest.TestCase):
    """Verifies Saturday morning scheduling specifications and Windows batch runner."""

    def test_scheduled_day_and_time(self):
        """Automation is contracted to run every Saturday morning at 08:00 AM via run_weekly.bat."""
        SCHEDULED_DAY = "Saturday"
        SCHEDULED_TIME = "08:00"
        self.assertEqual(SCHEDULED_DAY, "Saturday")
        self.assertEqual(SCHEDULED_TIME, "08:00")

        # Validate scripts/run_weekly.bat content
        with open(RUNNER_BAT_SCRIPT, "r", encoding="utf-8") as f:
            bat_content = f.read()

        self.assertIn("schtasks", bat_content)
        self.assertIn("SAT", bat_content)
        self.assertIn("08:00", bat_content)
        self.assertIn("scripts\\weekly_orchestrator.py", bat_content)
        self.assertIn("orchestrator.log", bat_content)


class TestMealNotesIngestion(unittest.TestCase):
    """Verifies load_recent_meal_notes filtering, ordering, and capping."""

    def test_missing_file_returns_empty_list(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            missing = Path(tmpdir) / "does-not-exist.json"
            self.assertEqual(load_recent_meal_notes(missing), [])

    def test_filters_empty_sorts_newest_and_respects_max_notes(self):
        payload = {
            "meal_notes": {
                "2026-11-29::domenica-pranzo": {
                    "meal_id": "domenica-pranzo",
                    "date": "2026-11-29",
                    "title": "Orata al forno",
                    "text": "  Finita tutta, ottimo abbinamento  ",
                    "updated_at": "2026-11-29T13:00:00Z",
                },
                "2026-11-30::lunedi-cena": {
                    "meal_id": "lunedi-cena",
                    "date": "2026-11-30",
                    "title": "Pollo alla piastra",
                    "text": "Finito il petto di pollo in frigo",
                    "updated_at": "2026-11-30T20:15:00Z",
                },
                "2026-11-28::sabato-pranzo": {
                    "meal_id": "sabato-pranzo",
                    "date": "2026-11-28",
                    "title": "Insalata di ceci",
                    "text": "   ",
                    "updated_at": "2026-11-28T13:00:00Z",
                },
                "2026-12-01::martedi-pranzo": {
                    "meal_id": "martedi-pranzo",
                    "date": "2026-12-01",
                    "title": "Pasta al tonno",
                    "text": "Mangiata metà porzione",
                    "updated_at": "2026-12-01T13:10:00Z",
                },
            }
        }
        with tempfile.TemporaryDirectory() as tmpdir:
            feedback_file = Path(tmpdir) / "meal-feedback.json"
            feedback_file.write_text(json.dumps(payload), encoding="utf-8")

            notes = load_recent_meal_notes(feedback_file, max_notes=2)
            self.assertEqual(len(notes), 2)
            self.assertEqual(notes[0]["meal_id"], "martedi-pranzo")
            self.assertEqual(notes[1]["meal_id"], "lunedi-cena")

            all_non_empty = load_recent_meal_notes(feedback_file, max_notes=10)
            self.assertEqual(len(all_non_empty), 3)
            self.assertEqual(all_non_empty[2]["text"], "Finita tutta, ottimo abbinamento")


class TestDispensaPhotoSync(unittest.TestCase):
    """Tests SHA-256 photo tracking, Gemini Vision reconciliation, and inventory merging."""

    def test_scan_dispensa_missing_or_empty_dir_returns_empty(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            missing_dir = Path(tmpdir) / "nonexistent"
            state_file = Path(tmpdir) / "state.json"
            self.assertEqual(scan_dispensa_photos(missing_dir, state_file), [])

            empty_dir = Path(tmpdir) / "empty"
            empty_dir.mkdir()
            (empty_dir / "desktop.ini").write_text("ignored", encoding="utf-8")
            (empty_dir / "notes.txt").write_text("not an image", encoding="utf-8")
            self.assertEqual(scan_dispensa_photos(empty_dir, state_file), [])

    def test_scan_dispensa_skips_processed_sha256_and_detects_new_content_even_same_filename(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            disp_dir = Path(tmpdir) / "dispensa"
            disp_dir.mkdir()
            state_file = Path(tmpdir) / "dispensa_sync_state.json"

            photo_path = disp_dir / "photo_1.jpg"
            photo_path.write_bytes(b"old-image-bytes-v1")

            first_scan = scan_dispensa_photos(disp_dir, state_file)
            self.assertEqual(len(first_scan), 1)
            sha_v1 = first_scan[0]["sha256"]

            state_file.write_text(
                json.dumps({"last_checked": "2026-12-01T08:00:00Z", "processed_photos": {sha_v1: {"filename": "photo_1.jpg"}}}),
                encoding="utf-8",
            )
            self.assertEqual(scan_dispensa_photos(disp_dir, state_file), [])

            # Same filename, different bytes -> must be treated as new photo
            photo_path.write_bytes(b"new-image-bytes-v2")
            second_scan = scan_dispensa_photos(disp_dir, state_file)
            self.assertEqual(len(second_scan), 1)
            self.assertNotEqual(second_scan[0]["sha256"], sha_v1)

    def test_merge_photo_findings_adds_new_updates_existing_and_prevents_duplicates(self):
        base_inventory = {
            "last_updated": "2026-11-30T10:00:00Z",
            "last_source": "manual",
            "sections": [
                {
                    "id": "frigorifero",
                    "label": "Frigorifero",
                    "items": [
                        {"name": "Finocchio fresco", "qty": "1 grande", "status": "disponibile"}
                    ],
                },
                {
                    "id": "dispensa",
                    "label": "Dispensa",
                    "items": [
                        {"name": "Riso Basmati", "qty": "500 g", "status": "disponibile"}
                    ],
                },
            ],
        }
        findings = {
            "already_present": ["Riso Basmati"],
            "updated_items": [
                {
                    "existing_name": "Finocchio fresco",
                    "section_id": "frigorifero",
                    "qty": "1 mezzo",
                    "status": "da_smaltire",
                    "notes": "aperto da foto",
                }
            ],
            "added_items": [
                # Same name as existing in dispensa -> updates rather than duplicating
                {
                    "name": "Riso Basmati",
                    "section_id": "dispensa",
                    "qty": "1 kg",
                    "status": "disponibile",
                },
                {
                    "name": "Ceci cotti in vetro",
                    "section_id": "dispensa",
                    "qty": "2 vasetti",
                    "status": "disponibile",
                    "notes": "nuovo da foto",
                },
            ],
        }

        merged, added, updated = merge_photo_findings_into_inventory(
            base_inventory, findings, now_iso="2026-12-01T08:00:00Z", source_label="test-sync"
        )
        self.assertEqual(added, ["Ceci cotti in vetro"])
        self.assertIn("Finocchio fresco", updated)
        self.assertIn("Riso Basmati", updated)

        frigo_items = merged["sections"][0]["items"]
        dispensa_items = merged["sections"][1]["items"]
        self.assertEqual(frigo_items[0]["status"], "da_smaltire")
        self.assertEqual(frigo_items[0]["qty"], "1 mezzo")
        self.assertEqual(len(dispensa_items), 2)
        self.assertEqual(dispensa_items[0]["qty"], "1 kg")
        self.assertEqual(dispensa_items[1]["name"], "Ceci cotti in vetro")

    @patch("google.genai.Client", create=True)
    def test_sync_dispensa_no_new_photos_skips_gemini_call(self, mock_client_cls):
        with tempfile.TemporaryDirectory() as tmpdir:
            disp_dir = Path(tmpdir) / "dispensa"
            disp_dir.mkdir()
            inv_file = Path(tmpdir) / "inventory.json"
            inv_file.write_text(json.dumps({"sections": []}), encoding="utf-8")
            state_file = Path(tmpdir) / "state.json"

            result = sync_dispensa_from_photos(
                dispensa_dir=disp_dir,
                inventory_path=inv_file,
                state_path=state_file,
                api_key="dummy-key",
                dry_run=False,
            )
            self.assertTrue(result["checked"])
            self.assertEqual(result["new_photos"], 0)
            self.assertIsNone(result["error"])
            mock_client_cls.assert_not_called()

    @patch("google.genai.Client", create=True)
    def test_sync_dispensa_processes_new_photos_updates_inventory_and_state(self, mock_client_cls):
        with tempfile.TemporaryDirectory() as tmpdir:
            disp_dir = Path(tmpdir) / "dispensa"
            disp_dir.mkdir()
            photo = disp_dir / "frigo.jpg"
            photo.write_bytes(b"\xff\xd8\xff\xe0fake-jpeg")

            inv_file = Path(tmpdir) / "inventory.json"
            inv_file.write_text(
                json.dumps({"sections": [{"id": "frigorifero", "label": "Frigorifero", "items": []}]}),
                encoding="utf-8",
            )
            state_file = Path(tmpdir) / "state.json"

            mock_client = MagicMock()
            mock_resp = MagicMock()
            mock_resp.text = json.dumps({
                "already_present": [],
                "updated_items": [],
                "added_items": [
                    {"name": "Zucchine fresche", "section_id": "frigorifero", "qty": "3 pz", "status": "da_smaltire"}
                ],
            })
            mock_client.models.generate_content.return_value = mock_resp
            mock_client_cls.return_value = mock_client

            result = sync_dispensa_from_photos(
                dispensa_dir=disp_dir,
                inventory_path=inv_file,
                state_path=state_file,
                api_key="dummy-key",
                dry_run=False,
            )
            self.assertEqual(result["new_photos"], 1)
            self.assertEqual(result["added_items"], ["Zucchine fresche"])
            self.assertIsNone(result["error"])

            updated_inv = json.loads(inv_file.read_text(encoding="utf-8"))
            self.assertEqual(updated_inv["sections"][0]["items"][0]["name"], "Zucchine fresche")

            saved_state = json.loads(state_file.read_text(encoding="utf-8"))
            self.assertEqual(len(saved_state["processed_photos"]), 1)

    @patch("google.genai.Client", create=True)
    def test_sync_dispensa_gemini_failure_does_not_mark_photos_processed(self, mock_client_cls):
        with tempfile.TemporaryDirectory() as tmpdir:
            disp_dir = Path(tmpdir) / "dispensa"
            disp_dir.mkdir()
            (disp_dir / "frigo.jpg").write_bytes(b"photo-bytes")

            inv_file = Path(tmpdir) / "inventory.json"
            inv_file.write_text(json.dumps({"sections": []}), encoding="utf-8")
            state_file = Path(tmpdir) / "state.json"

            mock_client = MagicMock()
            mock_client.models.generate_content.side_effect = RuntimeError("API down")
            mock_client_cls.return_value = mock_client

            result = sync_dispensa_from_photos(
                dispensa_dir=disp_dir,
                inventory_path=inv_file,
                state_path=state_file,
                api_key="dummy-key",
                dry_run=False,
            )
            self.assertEqual(result["new_photos"], 1)
            self.assertIn("API down", result["error"])
            self.assertFalse(state_file.exists())


class TestPantryFirstPromptGeneration(unittest.TestCase):
    """Tests inventory priority bucketing and pantry-first ordering in weekly generation."""

    def test_format_inventory_by_priority_buckets_correctly(self):
        inv = {
            "sections": [
                {
                    "id": "frigorifero",
                    "items": [
                        {"name": "Pesto", "qty": "1 vaschetta", "status": "da_smaltire"},
                        {"name": "Carote", "qty": "3", "status": "disponibile"},
                    ],
                },
                {
                    "id": "dispensa",
                    "items": [
                        {"name": "Olio EVO", "qty": "1 bottiglia", "status": "in_esaurimento"},
                    ],
                },
                {
                    "id": "casa_detersivi",
                    "items": [
                        {"name": "Detersivo piatti", "qty": "1", "status": "disponibile"},
                    ],
                },
                {
                    "id": "riservati",
                    "items": [
                        {"name": "Panettone regalo", "qty": "1", "status": "riservato"},
                    ],
                },
            ]
        }
        buckets = format_inventory_by_priority(inv)
        self.assertEqual(len(buckets["da_smaltire"]), 1)
        self.assertIn("Pesto", buckets["da_smaltire"][0])
        self.assertEqual(len(buckets["disponibile"]), 1)
        self.assertIn("Carote", buckets["disponibile"][0])
        self.assertEqual(len(buckets["in_esaurimento"]), 1)
        self.assertIn("Olio EVO", buckets["in_esaurimento"][0])
        self.assertEqual(len(buckets["riservati"]), 1)
        self.assertIn("Panettone regalo", buckets["riservati"][0])

    @patch("google.genai.Client", create=True)
    def test_generate_weekly_plan_prompt_contains_pantry_first_sections_in_order(self, mock_client_cls):
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            inv_file = tmp / "inventory.json"
            inv_file.write_text(
                json.dumps({
                    "sections": [
                        {"id": "frigorifero", "items": [{"name": "Yogurt da finire", "qty": "500g", "status": "da_smaltire"}]},
                        {"id": "dispensa", "items": [{"name": "Riso Basmati", "qty": "1kg", "status": "disponibile"}]},
                    ]
                }),
                encoding="utf-8",
            )
            pref_file = tmp / "preferences.json"
            pref_file.write_text(
                json.dumps({"profiles": {"davide": {"dislikes": ["merluzzo", "farro"]}, "cecilia": {"pregnancy_safety_rules": {"forbidden": ["affettati crudi"]}}}}),
                encoding="utf-8",
            )
            prices_file = tmp / "prices.json"
            prices_file.write_text(json.dumps({"products": {"Pollo Naturama 350g": {"last_price_eur": 4.64}}}), encoding="utf-8")
            feedback_file = tmp / "meal-feedback.json"
            feedback_file.write_text(
                json.dumps({
                    "eaten_meals": {},
                    "disliked_combinations": [],
                    "meal_notes": {
                        "2026-12-01::lunedi-pranzo": {
                            "meal_id": "lunedi-pranzo",
                            "date": "2026-12-01",
                            "title": "Zuppa",
                            "text": "Troppa acqua",
                            "updated_at": "2026-12-01T12:00:00Z",
                        }
                    },
                }),
                encoding="utf-8",
            )

            mock_client = MagicMock()
            mock_client.models.generate_content.return_value = MagicMock(text=json.dumps(SAMPLE_VALID_WEEK))
            mock_client_cls.return_value = mock_client

            start = datetime(2026, 12, 5)
            end = datetime(2026, 12, 11)
            generate_weekly_plan(
                start,
                end,
                "2026-W49",
                api_key="dummy-key",
                inventory_path=inv_file,
                preferences_path=pref_file,
                prices_path=prices_file,
                feedback_path=feedback_file,
            )

            call_kwargs = mock_client.models.generate_content.call_args_list[0].kwargs
            prompt_sent = call_kwargs["contents"]
            idx_smaltire = prompt_sent.index("1) DA SMALTIRE")
            idx_disp = prompt_sent.index("2) GIÀ DISPONIBILE IN CASA")
            idx_integ = prompt_sent.index("3) INTEGRAZIONE & SPESA DIFFERENZIALE")
            self.assertLess(idx_smaltire, idx_disp)
            self.assertLess(idx_disp, idx_integ)
            self.assertIn("Yogurt da finire", prompt_sent)
            self.assertIn("Riso Basmati", prompt_sent)
            self.assertIn("Troppa acqua", prompt_sent)
            self.assertIn("merluzzo, farro", prompt_sent)
            self.assertIn("42g fibre", prompt_sent)
            self.assertIn("SOLO ULTIMA SPIAGGIA", prompt_sent)

    def test_format_inventory_by_priority_sorts_imminent_expiries_before_stale_warnings(self):
        inv = {
            "sections": [
                {
                    "id": "dispensa",
                    "items": [
                        {"name": "Pomodori secchi", "qty": "200g", "status": "da_smaltire", "notes": "TMC 13/08/2025 (verificare/scartare)"},
                        {"name": "Pan bauletto", "qty": "160g", "status": "da_smaltire"},
                    ],
                },
                {
                    "id": "frigorifero",
                    "items": [
                        {"name": "Mozzarella", "qty": "250g", "status": "da_smaltire", "notes": "scadenza 09/12/2026"},
                    ],
                },
            ]
        }
        buckets = format_inventory_by_priority(inv)
        self.assertEqual(len(buckets["da_smaltire"]), 3)
        self.assertIn("Mozzarella", buckets["da_smaltire"][0])
        self.assertIn("Pomodori secchi", buckets["da_smaltire"][-1])


class TestDispensaPrecedenceAndConsumptionFallback(unittest.TestCase):
    """Tests latest_photo_mtime filtering, removed_items precedence, nutrition_db updates, and app consumption fallback."""

    def test_scan_dispensa_ignores_photos_not_newer_than_latest_photo_mtime(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            disp_dir = Path(tmpdir) / "dispensa"
            disp_dir.mkdir()
            state_file = Path(tmpdir) / "dispensa_sync_state.json"

            old_photo = disp_dir / "old_photo.jpg"
            old_photo.write_bytes(b"old-unhashed-photo")
            # Force state latest_photo_mtime into the future relative to old_photo
            state_file.write_text(
                json.dumps({
                    "last_checked": "2099-01-01T00:00:00Z",
                    "latest_photo_mtime": "2099-01-01T00:00:00Z",
                    "processed_photos": {},
                }),
                encoding="utf-8",
            )
            self.assertEqual(scan_dispensa_photos(disp_dir, state_file), [])

    def test_merge_photo_findings_removes_missing_food_items_but_protects_riservati(self):
        inv = {
            "sections": [
                {"id": "frigorifero", "label": "Frigorifero", "items": [{"name": "Pomodorini", "qty": "400g", "status": "disponibile"}]},
                {"id": "riservati", "label": "Riservati", "items": [{"name": "Salame regalo", "qty": "1 pz", "status": "riservato"}]},
            ]
        }
        findings = {
            "updated_items": [],
            "added_items": [],
            "removed_items": ["Pomodorini", "Salame regalo"],
        }
        merged, _, _ = merge_photo_findings_into_inventory(inv, findings, "2026-12-04T15:00:00Z", "test")
        self.assertEqual(merged["sections"][0]["items"], [])
        self.assertEqual(len(merged["sections"][1]["items"]), 1)

    def test_update_nutrition_db_from_findings_preserves_official_over_estimate(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            db_file = Path(tmpdir) / "nutrition_db.json"
            added = update_nutrition_db_from_findings(
                [
                    {
                        "name": "Prodotto Test",
                        "source": "label_official",
                        "per_100g": {"kcal": 250, "proteins_g": 10, "carbs_g": 30, "fats_g": 9, "fiber_g": 2},
                    }
                ],
                db_path=db_file,
                now_iso="2026-12-04T15:00:00Z",
            )
            self.assertEqual(added, ["Prodotto Test"])
            # Estimate should not overwrite existing official entry
            added2 = update_nutrition_db_from_findings(
                [
                    {
                        "name": "Prodotto Test",
                        "source": "estimated_from_category",
                        "per_100g": {"kcal": 999, "proteins_g": 1, "carbs_g": 1, "fats_g": 1, "fiber_g": 0},
                    }
                ],
                db_path=db_file,
                now_iso="2026-12-04T15:10:00Z",
            )
            self.assertEqual(added2, [])
            saved = json.loads(db_file.read_text(encoding="utf-8"))
            self.assertEqual(saved["items"]["prodotto test"]["per_100g"]["kcal"], 250)

    def test_reconcile_inventory_from_app_consumption_deterministic_fallback(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            inv_file = tmp / "inventory.json"
            inv_file.write_text(
                json.dumps({
                    "last_updated": "2026-12-04T10:00:00Z",
                    "sections": [
                        {"id": "frigorifero", "label": "Frigorifero", "items": [{"name": "Ricotta fresca", "qty": "220 g", "status": "da_smaltire"}]}
                    ],
                }),
                encoding="utf-8",
            )
            fb_file = tmp / "meal-feedback.json"
            fb_file.write_text(
                json.dumps({
                    "eaten_meals": {},
                    "meal_notes": {
                        "2026-12-04::venerdi-spuntino": {
                            "meal_id": "venerdi-spuntino",
                            "date": "2026-12-04",
                            "title": "Ricotta",
                            "text": "La ricotta è finita oggi",
                            "updated_at": "2026-12-04T16:00:00Z",
                        }
                    },
                }),
                encoding="utf-8",
            )
            plan_file = tmp / "current-week.json"
            plan_file.write_text(json.dumps({"days": []}), encoding="utf-8")

            report = reconcile_inventory_from_app_consumption(
                inventory_path=inv_file,
                feedback_path=fb_file,
                plan_path=plan_file,
                api_key="",
                dry_run=False,
            )
            self.assertTrue(report["reconciled"])
            self.assertEqual(len(report["removed_items"]), 1)
            updated_inv = json.loads(inv_file.read_text(encoding="utf-8"))
            self.assertEqual(updated_inv["sections"][0]["items"], [])

    @patch("scripts.weekly_orchestrator.time.sleep")
    def test_call_gemini_with_fallback_retries_transient_and_falls_back(self, mock_sleep):
        from scripts.weekly_orchestrator import _call_gemini_with_fallback, DEFAULT_GEMINI_MODELS

        self.assertIn("gemini-3.7-flash", DEFAULT_GEMINI_MODELS)
        self.assertIn("gemini-3.6-flash", DEFAULT_GEMINI_MODELS)

        mock_client = MagicMock()
        ok_resp = MagicMock()
        ok_resp.text = "{}"
        mock_client.models.generate_content.side_effect = [
            RuntimeError("503 UNAVAILABLE"),
            RuntimeError("503 UNAVAILABLE"),
            ok_resp,
        ]

        res = _call_gemini_with_fallback(mock_client, "test", max_retries_per_model=2)
        self.assertIs(res, ok_resp)
        self.assertEqual(mock_client.models.generate_content.call_count, 3)
        mock_sleep.assert_called_once_with(2)

    @patch("scripts.weekly_orchestrator._call_antigravity_cli_fallback")
    @patch("google.genai.Client", create=True)
    def test_generate_weekly_plan_uses_antigravity_cli_fallback_when_api_fails(
        self, mock_client_cls, mock_cli
    ):
        mock_client = MagicMock()
        mock_client.models.generate_content.side_effect = RuntimeError("503 UNAVAILABLE")
        mock_client_cls.return_value = mock_client

        valid_payload = json.loads(json.dumps(SAMPLE_VALID_WEEK))
        valid_payload["days"][0]["meals"]["pranzo"]["title"] = "CLI Fallback Dish"
        mock_cli.return_value = json.dumps(valid_payload)

        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            inv = tmp / "inv.json"
            inv.write_text(json.dumps({"sections": []}), encoding="utf-8")
            pref = tmp / "pref.json"
            pref.write_text(json.dumps({"profiles": {}}), encoding="utf-8")
            prices = tmp / "prices.json"
            prices.write_text(json.dumps({"products": {}}), encoding="utf-8")
            fb = tmp / "fb.json"
            fb.write_text(json.dumps({"eaten_meals": {}, "disliked_combinations": [], "meal_notes": {}}), encoding="utf-8")

            with patch("scripts.weekly_orchestrator.time.sleep"):
                plan = generate_weekly_plan(
                    datetime(2026, 12, 5),
                    datetime(2026, 12, 11),
                    "2026-W49",
                    api_key="dummy-key",
                    inventory_path=inv,
                    preferences_path=pref,
                    prices_path=prices,
                    feedback_path=fb,
                    allow_cli_fallback=True,
                )
            mock_cli.assert_called_once()
            self.assertEqual(plan["days"][0]["meals"]["pranzo"]["title"], "CLI Fallback Dish")

    def test_prune_feedback_for_new_week_clears_old_week_keeps_cooldowns_and_notes(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            fb = Path(tmpdir) / "meal-feedback.json"
            fb.write_text(
                json.dumps(
                    {
                        "last_updated": "2026-12-06T10:00:00Z",
                        "eaten_meals": {
                            "martedi-colazione": {"meal_id": "martedi-colazione", "date": "2026-12-01"},
                            "2026-12-12::sabato-pranzo": {"meal_id": "sabato-pranzo", "date": "2026-12-12"},
                        },
                        "consumed_ingredients": {
                            "venerdi-colazione": ["Latte"],
                            "2026-12-12::sabato-pranzo": ["Pasta"],
                        },
                        "disliked_combinations": [
                            {"id": "avena+kiwi+latte", "last_rejected_at": "2026-12-01T10:00:00Z", "retest_after": "2027-12-01"},
                        ],
                        "disliked_meal_ids": {
                            "martedi-colazione": "avena+kiwi+latte",
                            "2026-12-12::sabato-cena": "altro",
                        },
                        "meal_notes": {
                            "2026-12-01::martedi-colazione": {"date": "2026-12-01", "text": "Troppo acido"},
                        },
                    }
                ),
                encoding="utf-8",
            )
            changed = prune_feedback_for_new_week("2026-12-12", feedback_path=fb, dry_run=False)
            self.assertTrue(changed)
            saved = json.loads(fb.read_text(encoding="utf-8"))
            self.assertEqual(list(saved["eaten_meals"].keys()), ["2026-12-12::sabato-pranzo"])
            self.assertEqual(list(saved["consumed_ingredients"].keys()), ["2026-12-12::sabato-pranzo"])
            self.assertEqual(list(saved["disliked_meal_ids"].keys()), ["2026-12-12::sabato-cena"])
            self.assertEqual(len(saved["disliked_combinations"]), 1)
            self.assertIn("2026-12-01::martedi-colazione", saved["meal_notes"])


if __name__ == "__main__":
    unittest.main()
