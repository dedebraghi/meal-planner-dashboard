import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  applyInventoryAction,
  computeMealPantryWarnings,
  parseQuantity,
  parseQuantityWithFallbackUnit,
  reconcilePantry,
} from "../src/lib/pantry-reconciler.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "..", "src", "data");

function loadJson(filename) {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, filename), "utf8"));
}

test("parseQuantity handles multipacks, parenthesized totals, ranges and top-level plus correctly", () => {
  assert.deepEqual(parseQuantity("400 g (4 × 100 g)"), {
    value: 400,
    unit: "g",
    approximate: false,
  });
  assert.deepEqual(parseQuantity("800 g (2 × 400 g)"), {
    value: 800,
    unit: "g",
    approximate: false,
  });
  assert.deepEqual(parseQuantity("1400 g (2 × 700 g)"), {
    value: 1400,
    unit: "g",
    approximate: false,
  });
  assert.deepEqual(parseQuantity("315 g (3 × 105 g)"), {
    value: 315,
    unit: "g",
    approximate: false,
  });
  assert.deepEqual(
    parseQuantity("~450-550 g (2 pezzi: ~200 g in busta + ~300 g in pellicola)"),
    {
      value: 500,
      unit: "g",
      approximate: true,
    }
  );
  assert.deepEqual(
    parseQuantity("1 tavoletta sigillata (100 g) + 1 aperta (~50-70 g)"),
    {
      value: 160,
      unit: "g",
      approximate: true,
    }
  );
  assert.deepEqual(parseQuantity("~80-100 g sgocciolato (vaso 545 g, ~25-30%)"), {
    value: 90,
    unit: "g",
    approximate: true,
  });
  assert.deepEqual(parseQuantity("~650-700 ml (bottiglia 1 L, ~65-70%)"), {
    value: 675,
    unit: "ml",
    approximate: true,
  });
  assert.deepEqual(parseQuantity("3 × 80 g (168 g sgocciolato)"), {
    value: 168,
    unit: "g",
    approximate: false,
  });
  assert.deepEqual(parseQuantity("1 porzione (~350 g)"), {
    value: 350,
    unit: "g",
    approximate: true,
  });
  assert.deepEqual(parseQuantity("1 sacchetto pieno (~500 g - 1 kg)"), {
    value: 750,
    unit: "g",
    approximate: true,
  });
});

test("parseQuantityWithFallbackUnit and update_item normalize bare numbers using item unit", () => {
  assert.deepEqual(parseQuantityWithFallbackUnit("400", "g"), {
    value: 400,
    unit: "g",
    approximate: false,
  });

  const sampleInv = {
    last_updated: "2026-12-13T23:58:00Z",
    last_source: "Test",
    sections: [
      {
        id: "frigorifero",
        label: "Frigorifero",
        items: [
          {
            name: "Barduca Verza tagliata BIO",
            qty: "600 g (2 × 300 g)",
            status: "disponibile",
          },
        ],
      },
    ],
  };

  const updated = applyInventoryAction(
    sampleInv,
    {
      action: "update_item",
      sectionId: "frigorifero",
      itemKey: "frigorifero::barduca verza tagliata bio",
      itemName: "Barduca Verza tagliata BIO",
      qtyText: "200",
      status: "disponibile",
    },
    new Date("2026-12-18T08:00:00.000Z")
  );

  const verza = updated.sections[0].items[0];
  assert.equal(verza.manual_override.qty_text, "200 g");
  assert.equal(verza.manual_override.qty_value, 200);
  assert.equal(verza.manual_override.qty_unit, "g");
});

test("live pantry reconciliation resolves mozzarella, grana, leftover soup, and zero Friday warnings", () => {
  const inv = loadJson("inventory.json");
  const cw = loadJson("current-week.json");
  const fb = loadJson("meal-feedback.json");
  const ndb = loadJson("nutrition_db.json");

  const rec = reconcilePantry(inv, cw, fb, ndb);
  const frigo = rec.sections.find((s) => s.id === "frigorifero");
  assert.ok(frigo, "frigorifero section must exist");

  const mozzarella = frigo.items.find(
    (r) => r.item.name === "La Maremmana Mozzarella di bufala"
  );
  assert.ok(mozzarella, "Mozzarella di bufala must remain active (300 g)");
  assert.equal(mozzarella.isDepleted, false);
  assert.equal(mozzarella.effectiveQtyValue, 300);

  const grana = frigo.items.find(
    (r) => r.item.name === "Grana Padano / Parmigiano Reggiano DOP"
  );
  assert.ok(grana, "Grana Padano must exist");
  assert.equal(grana.effectiveQtyValue, 465);

  const zuppa = frigo.items.find(
    (r) =>
      r.item.name ===
      "Avanzo zuppa di lenticchie, spinaci BIO e carote BIO (giovedì pranzo)"
  );
  assert.ok(zuppa, "Leftover soup must be present in frigorifero");
  assert.equal(zuppa.effectiveStatus, "da_smaltire");
  assert.equal(zuppa.effectiveQtyValue, 350);

  const warnings = computeMealPantryWarnings(cw, rec, fb, ndb);
  const fridayIds = [
    "venerdi-colazione",
    "venerdi-pranzo",
    "venerdi-spuntino_pomeriggio",
    "venerdi-cena",
    "venerdi-dopocena",
  ];
  for (const mealId of fridayIds) {
    assert.equal(
      warnings[mealId],
      undefined,
      `Expected zero warnings for ${mealId}, got ${JSON.stringify(warnings[mealId])}`
    );
  }
});

test("same-day meals eaten AFTER manual_override.updated_at are deducted, BEFORE are absorbed", () => {
  const inv = {
    last_updated: "2026-12-13T23:58:00Z",
    last_source: "Test",
    sections: [
      {
        id: "frigorifero",
        label: "Frigorifero",
        items: [
          {
            name: "Barduca Spinaci BIO PL",
            qty: "800 g (2 × 400 g)",
            status: "da_smaltire",
            manual_override: {
              qty_text: "400 g",
              qty_value: 400,
              qty_unit: "g",
              status: "da_smaltire",
              depleted: false,
              updated_at: "2026-12-18T10:00:00.000Z",
              effective_date: "2026-12-18",
            },
            depleted: false,
          },
        ],
      },
    ],
  };

  const plan = {
    week_id: "2026-W50",
    week_start: "2026-12-18",
    week_end: "2026-12-18",
    macro_target: { kcal: 2063, carbs_g: 251, proteins_g: 112, fats_g: 68 },
    cart_summary: { total_estimated_eur: 0, items_count: 0, cart_url: "", last_updated: "", store: "", grouped_items: [] },
    days: [
      {
        id: "venerdi-2026-12-18",
        day_name: "Venerdì",
        date: "2026-12-18",
        daily_macros: { kcal: 0, proteins_g: 0, carbs_g: 0, fats_g: 0 },
        meals: {
          pranzo: {
            id: "venerdi-pranzo",
            meal_type: "pranzo",
            title: "Pranzo spinaci",
            category: "Formaggi",
            kcal: 500,
            macros: { proteins_g: 20, carbs_g: 50, fats_g: 20 },
            ingredients: [{ name: "Barduca Spinaci BIO PL", qty: "150 g", category: "frigorifero" }],
            recipe_steps: ["Cuoci"],
          },
          cena: {
            id: "venerdi-cena",
            meal_type: "cena",
            title: "Cena spinaci",
            category: "Carne Bianca",
            kcal: 500,
            macros: { proteins_g: 30, carbs_g: 40, fats_g: 15 },
            ingredients: [{ name: "Barduca Spinaci BIO PL", qty: "200 g", category: "frigorifero" }],
            recipe_steps: ["Cuoci"],
          },
        },
      },
    ],
  };

  const feedback = {
    last_updated: "2026-12-18T19:30:00.000Z",
    eaten_meals: {
      "2026-12-18::venerdi-pranzo": {
        meal_id: "venerdi-pranzo",
        date: "2026-12-18",
        meal_type: "pranzo",
        title: "Pranzo spinaci",
        eaten_at: "2026-12-18T09:00:00.000Z", // before 10:00 override -> absorbed
      },
      "2026-12-18::venerdi-cena": {
        meal_id: "venerdi-cena",
        date: "2026-12-18",
        meal_type: "cena",
        title: "Cena spinaci",
        eaten_at: "2026-12-18T19:30:00.000Z", // after 10:00 override -> deducted
      },
    },
    consumed_ingredients: {},
    disliked_combinations: [],
  };

  const rec = reconcilePantry(inv, plan, feedback);
  const spinaci = rec.sections[0].items[0];
  assert.equal(spinaci.absorbedMeals.length, 1);
  assert.equal(spinaci.absorbedMeals[0].mealId, "venerdi-pranzo");
  assert.equal(spinaci.deductedAmount, 200);
  assert.equal(spinaci.effectiveQtyValue, 200);
});

test("depleted brand falls back to active nutrition_db equivalent in computeMealPantryWarnings", () => {
  const ndb = loadJson("nutrition_db.json");
  const inv = {
    last_updated: "2026-12-13T23:58:00Z",
    last_source: "Test",
    sections: [
      {
        id: "frigorifero",
        label: "Frigorifero",
        items: [
          {
            name: "Esselunga Uova fresche medie da allevamento all'aperto",
            qty: "2 uova",
            status: "in_esaurimento",
            depleted: true,
          },
          {
            name: "le Naturelle 6 uova allevamento all'aperto vitamina D",
            qty: "6 uova",
            status: "disponibile",
            depleted: false,
          },
        ],
      },
    ],
  };

  const plan = {
    week_id: "2026-W50",
    week_start: "2026-12-18",
    week_end: "2026-12-18",
    macro_target: { kcal: 2063, carbs_g: 251, proteins_g: 112, fats_g: 68 },
    cart_summary: { total_estimated_eur: 0, items_count: 0, cart_url: "", last_updated: "", store: "", grouped_items: [] },
    days: [
      {
        id: "venerdi-2026-12-18",
        day_name: "Venerdì",
        date: "2026-12-18",
        daily_macros: { kcal: 0, proteins_g: 0, carbs_g: 0, fats_g: 0 },
        meals: {
          pranzo: {
            id: "venerdi-pranzo",
            meal_type: "pranzo",
            title: "Uova",
            category: "Uova",
            kcal: 300,
            macros: { proteins_g: 20, carbs_g: 10, fats_g: 15 },
            ingredients: [{ name: "Esselunga Uova fresche medie", qty: "120 g", category: "frigorifero" }],
            recipe_steps: ["Cuoci"],
          },
        },
      },
    ],
  };

  const fb = { last_updated: "", eaten_meals: {}, consumed_ingredients: {}, disliked_combinations: [] };
  const rec = reconcilePantry(inv, plan, fb, ndb);
  const warnings = computeMealPantryWarnings(plan, rec, fb, ndb);
  assert.equal(warnings["venerdi-pranzo"], undefined);
});
