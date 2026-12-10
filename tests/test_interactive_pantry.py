"""
Tests for interactive pantry fields (`depleted`, `manual_override`, `extra_deducted_meals`)
and their integration with weekly_orchestrator.py.
"""

import json
import tempfile
import unittest
from pathlib import Path

from scripts.weekly_orchestrator import (
    format_inventory_by_priority,
    merge_photo_findings_into_inventory,
    reconcile_inventory_from_app_consumption,
)


class TestInteractivePantryOrchestrator(unittest.TestCase):
    def test_format_inventory_by_priority_excludes_depleted_and_uses_manual_override(self):
        inv = {
            "sections": [
                {
                    "id": "freezer",
                    "label": "Freezer",
                    "items": [
                        {
                            "name": "Gamberi Smart",
                            "qty": "400 g",
                            "status": "disponibile",
                            "depleted": True,
                        },
                        {
                            "name": "Filetto di salmone",
                            "qty": "458 g",
                            "status": "disponibile",
                            "manual_override": {
                                "qty_text": "220 g",
                                "status": "da_smaltire",
                                "depleted": False,
                                "updated_at": "2026-12-10T10:00:00Z",
                                "effective_date": "2026-12-10",
                            },
                        },
                    ],
                }
            ]
        }
        buckets = format_inventory_by_priority(inv)
        all_labels = buckets["da_smaltire"] + buckets["disponibile"] + buckets["in_esaurimento"]
        self.assertFalse(any("Gamberi" in lbl for lbl in all_labels))
        self.assertEqual(len(buckets["da_smaltire"]), 1)
        self.assertIn("220 g", buckets["da_smaltire"][0])

    def test_merge_photo_findings_preserves_newer_manual_override_and_clears_older(self):
        inv = {
            "last_updated": "2026-12-04T15:00:00Z",
            "sections": [
                {
                    "id": "frigorifero",
                    "label": "Frigorifero",
                    "items": [
                        {
                            "name": "Ricotta Fresca",
                            "qty": "220 g",
                            "status": "da_smaltire",
                            "manual_override": {
                                "qty_text": "110 g",
                                "status": "da_smaltire",
                                "depleted": False,
                                "updated_at": "2026-12-10T18:00:00Z",
                                "effective_date": "2026-12-10",
                            },
                        },
                        {
                            "name": "Yogurt Bianco",
                            "qty": "250 g",
                            "status": "da_smaltire",
                            "manual_override": {
                                "qty_text": "100 g",
                                "status": "in_esaurimento",
                                "depleted": False,
                                "updated_at": "2026-12-08T10:00:00Z",
                                "effective_date": "2026-12-08",
                            },
                        },
                    ],
                }
            ],
        }
        findings = {
            "updated_items": [
                {
                    "existing_name": "Ricotta Fresca",
                    "section_id": "frigorifero",
                    "qty": "200 g",
                    "status": "disponibile",
                },
                {
                    "existing_name": "Yogurt Bianco",
                    "section_id": "frigorifero",
                    "qty": "500 g",
                    "status": "disponibile",
                },
            ],
            "added_items": [],
            "removed_items": [],
        }

        merged, _, _ = merge_photo_findings_into_inventory(
            inv,
            findings,
            now_iso="2026-12-10T19:00:00Z",
            source_label="Photo sync",
            latest_photo_mtime="2026-12-10T12:00:00Z",
        )
        items = merged["sections"][0]["items"]
        ricotta = items[0]
        yogurt = items[1]

        # Ricotta manual override (18:00) is newer than photo (12:00) -> preserved
        self.assertIn("manual_override", ricotta)
        self.assertEqual(ricotta["manual_override"]["qty_text"], "110 g")

        # Yogurt manual override (Dec 08) is older than photo (Dec 10) -> photo wins & clears override
        self.assertNotIn("manual_override", yogurt)
        self.assertEqual(yogurt["qty"], "500 g")

    def test_reconcile_inventory_removes_manually_depleted_items_even_without_eaten_meals(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            tmp = Path(tmpdir)
            inv_path = tmp / "inventory.json"
            fb_path = tmp / "meal-feedback.json"
            plan_path = tmp / "current-week.json"

            inv_path.write_text(
                json.dumps(
                    {
                        "last_updated": "2026-12-04T15:00:00Z",
                        "sections": [
                            {
                                "id": "freezer",
                                "label": "Freezer",
                                "items": [
                                    {
                                        "name": "Gamberi Smart",
                                        "qty": "400 g",
                                        "status": "disponibile",
                                        "depleted": True,
                                        "depleted_at": "2026-12-10T12:00:00Z",
                                    },
                                    {
                                        "name": "Pollo Naturama",
                                        "qty": "365 g",
                                        "status": "disponibile",
                                    },
                                ],
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )
            fb_path.write_text(
                json.dumps({"eaten_meals": {}, "meal_notes": {}, "consumed_ingredients": {}}),
                encoding="utf-8",
            )
            plan_path.write_text(json.dumps({"days": []}), encoding="utf-8")

            report = reconcile_inventory_from_app_consumption(
                inventory_path=inv_path,
                feedback_path=fb_path,
                plan_path=plan_path,
                api_key="",
                dry_run=False,
            )
            self.assertTrue(report["reconciled"])
            saved = json.loads(inv_path.read_text(encoding="utf-8"))
            names = [it["name"] for it in saved["sections"][0]["items"]]
            self.assertEqual(names, ["Pollo Naturama"])


if __name__ == "__main__":
    unittest.main()
