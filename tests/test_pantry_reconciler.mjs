import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  applyInventoryAction,
  computeMealPantryWarnings,
  getInventoryItemKey,
  parseQuantity,
  reconcilePantry,
} from "../src/lib/pantry-reconciler.ts";
import {
  applyFeedbackAction,
  getConsumedIngredientsForMeal,
  getDislikedComboIdForMeal,
  getEatenMealRecord,
  getMealNoteText,
} from "../src/lib/combination-normalizer.ts";

const nutritionDb = JSON.parse(
  fs.readFileSync(
    path.join(process.cwd(), "src/data/nutrition_db.json"),
    "utf-8"
  )
);

function makePlan(days) {
  return {
    week_id: "2026-W49",
    week_start: "2026-12-05",
    week_end: "2026-12-11",
    macro_target: {
      kcal: 2063,
      carbs_g: 251,
      proteins_g: 112,
      fats_g: 68,
      fiber_g: 42,
    },
    cart_summary: {
      total_estimated_eur: 10,
      items_count: 1,
      cart_url: "https://spesaonline.esselunga.it/commerce/nav/supermercato/carrello",
      last_updated: "2026-12-05T10:00:00Z",
      store: "Esselunga",
    },
    days,
  };
}

function makeDay(id, date, dayName, cenaMeal, pranzoMeal = null) {
  const emptyMeal = (slotId, mealType) => ({
    id: slotId,
    meal_type: mealType,
    title: "Pasto base",
    category: "Base",
    kcal: 300,
    macros: { carbs_g: 30, proteins_g: 15, fats_g: 10 },
    ingredients: [],
    recipe_steps: ["Prepara"],
  });
  return {
    id,
    day_name: dayName,
    date,
    daily_macros: { kcal: 2000, carbs_g: 250, proteins_g: 110, fats_g: 65 },
    meals: {
      colazione: emptyMeal(`${id}-col`, "colazione"),
      pranzo: pranzoMeal || emptyMeal(`${id}-pra`, "pranzo"),
      spuntino_pomeriggio: emptyMeal(`${id}-spu`, "spuntino_pomeriggio"),
      cena: cenaMeal,
      dopocena: emptyMeal(`${id}-dop`, "dopocena"),
    },
  };
}

function makeShrimpMeal(id, title = "Pasta con gamberi Smart surgelati") {
  return {
    id,
    meal_type: "cena",
    title,
    category: "Pesce",
    kcal: 550,
    macros: { carbs_g: 70, proteins_g: 35, fats_g: 12 },
    ingredients: [
      { name: "Gamberi Smart surgelati", qty: "180g", category: "pesce" },
      { name: "Olio EVO Carapelli", qty: "10g", category: "condimenti" },
    ],
    recipe_steps: ["Cuoci i gamberi"],
  };
}

function makeBaseInventory() {
  return {
    last_updated: "2026-12-04T15:08:00Z",
    last_source: "Test",
    sections: [
      {
        id: "frigorifero",
        label: "Frigorifero",
        items: [
          {
            name: "Esselunga Latte UHT parzialmente scremato",
            qty: "1 brick (in frigo)",
            status: "disponibile",
          },
          {
            name: "Composta / frutta cotta in vaschetta trasparente",
            qty: "~50% vaschetta",
            status: "da_smaltire",
          },
        ],
      },
      {
        id: "freezer",
        label: "Freezer",
        items: [
          {
            name: "Smart Gamberi indopacifici sgusciati scottati surgelati",
            qty: "~300-400 g (busta da 400 g)",
            status: "disponibile",
          },
        ],
      },
      {
        id: "dispensa",
        label: "Dispensa",
        items: [
          {
            name: "Esselunga Latte UHT parzialmente scremato",
            qty: "1 brick chiuso (1 L)",
            status: "disponibile",
          },
          {
            name: "Carapelli Olio EVO Oro Verde 100% Italiano",
            qty: "1 L (bottiglia scura)",
            status: "disponibile",
          },
        ],
      },
      {
        id: "riservati",
        label: "Riservati",
        items: [{ name: "Salame regalo", qty: "1 pacchetto", status: "riservato" }],
      },
    ],
  };
}

function makeEmptyFeedback() {
  return {
    last_updated: "2026-12-08T10:00:00Z",
    eaten_meals: {},
    consumed_ingredients: {},
    disliked_combinations: [],
    disliked_meal_ids: {},
    meal_notes: {},
  };
}

test("parseQuantity handles real inventory strings accurately", () => {
  assert.deepEqual(parseQuantity("~300-400 g (busta da 400 g)"), {
    value: 350,
    unit: "g",
    approximate: true,
  });
  assert.deepEqual(parseQuantity("3 × 80 g (168 g sgocciolato)"), {
    value: 168,
    unit: "g",
    approximate: false,
  });
  assert.deepEqual(parseQuantity("1 brick (in frigo)"), {
    value: 1000,
    unit: "ml",
    approximate: false,
  });
  assert.deepEqual(parseQuantity("2-3 kiwi (vaschetta da 500 g aperta)"), {
    value: 2.5,
    unit: "pz",
    approximate: true,
  });
  assert.deepEqual(parseQuantity("~50% vaschetta"), {
    value: 50,
    unit: "pct",
    approximate: true,
  });
  assert.equal(parseQuantity("scorta completa"), null);
});

test("Case A1/A2: depleted gamberi + checked pasta with gamberi in any order causes zero double count", () => {
  const plan = makePlan([
    makeDay("martedi-2026-12-08", "2026-12-08", "Martedì", makeShrimpMeal("martedi-cena")),
  ]);
  const feedback = makeEmptyFeedback();
  feedback.eaten_meals["martedi-cena"] = {
    meal_id: "martedi-cena",
    date: "2026-12-08",
    meal_type: "cena",
    title: "Pasta con gamberi Smart surgelati",
    eaten_at: "2026-12-08T20:00:00Z",
  };

  let inv = makeBaseInventory();
  const shrimpKey = getInventoryItemKey("freezer", inv.sections[1].items[0]);
  inv = applyInventoryAction(
    inv,
    { action: "mark_depleted", sectionId: "freezer", itemKey: shrimpKey },
    new Date("2026-12-08T19:00:00Z")
  );

  const res = reconcilePantry(inv, plan, feedback, nutritionDb);
  assert.equal(res.depletedItems.length, 1);
  assert.equal(res.depletedItems[0].effectiveQtyValue, 0);
  assert.equal(res.depletedItems[0].depletedReason, "manual");
  assert.equal(res.depletedItems[0].absorbedMeals.length, 1);
});

test("Case A3: manual partial override on Tuesday absorbs Tuesday meal and resumes deducting on Thursday", () => {
  const plan = makePlan([
    makeDay("martedi-2026-12-08", "2026-12-08", "Martedì", makeShrimpMeal("martedi-cena")),
    makeDay("giovedi-2026-12-10", "2026-12-10", "Giovedì", makeShrimpMeal("giovedi-cena")),
  ]);

  let inv = makeBaseInventory();
  const shrimpKey = getInventoryItemKey("freezer", inv.sections[1].items[0]);
  inv = applyInventoryAction(
    inv,
    {
      action: "update_item",
      sectionId: "freezer",
      itemKey: shrimpKey,
      qtyText: "220 g",
    },
    new Date("2026-12-08T19:00:00Z")
  );

  const feedback = makeEmptyFeedback();
  // User checks Tuesday dinner 5 minutes later: must be absorbed (remain 220g)
  feedback.eaten_meals["martedi-cena"] = {
    meal_id: "martedi-cena",
    date: "2026-12-08",
    meal_type: "cena",
    title: "Pasta con gamberi Smart surgelati",
    eaten_at: "2026-12-08T19:05:00Z",
  };

  let res = reconcilePantry(inv, plan, feedback, nutritionDb);
  let shrimpRec = res.sections.find((s) => s.id === "freezer").items[0];
  assert.equal(shrimpRec.effectiveQtyValue, 220);
  assert.equal(shrimpRec.absorbedMeals.length, 1);

  // User also checks Thursday dinner: must deduct 180g leaving 40g
  feedback.eaten_meals["giovedi-cena"] = {
    meal_id: "giovedi-cena",
    date: "2026-12-10",
    meal_type: "cena",
    title: "Pasta con gamberi Smart surgelati",
    eaten_at: "2026-12-10T20:00:00Z",
  };
  res = reconcilePantry(inv, plan, feedback, nutritionDb);
  shrimpRec = res.sections.find((s) => s.id === "freezer").items[0];
  assert.equal(shrimpRec.effectiveQtyValue, 40);

  // Explicit force_deduct_meal for Tuesday drains remaining 40g -> depleted
  inv = applyInventoryAction(
    inv,
    {
      action: "force_deduct_meal",
      sectionId: "freezer",
      itemKey: shrimpKey,
      mealId: "martedi-cena",
    },
    new Date("2026-12-10T21:00:00Z")
  );
  res = reconcilePantry(inv, plan, feedback, nutritionDb);
  assert.equal(res.depletedItems.length, 1);
  assert.equal(res.depletedItems[0].depletedReason, "consumed");
});

test("Case B & C: off-plan depletion triggers meal warning; checking meal deducts only recipe qty", () => {
  const plan = makePlan([
    makeDay("giovedi-2026-12-10", "2026-12-10", "Giovedì", makeShrimpMeal("giovedi-cena")),
  ]);
  const feedback = makeEmptyFeedback();
  let inv = makeBaseInventory();

  // Case C: checking meal with 350g gamberi in pantry deducts 180g -> 170g remaining
  const fbChecked = makeEmptyFeedback();
  fbChecked.eaten_meals["giovedi-cena"] = {
    meal_id: "giovedi-cena",
    date: "2026-12-10",
    meal_type: "cena",
    title: "Pasta con gamberi Smart surgelati",
    eaten_at: "2026-12-10T20:00:00Z",
  };
  const resChecked = reconcilePantry(inv, plan, fbChecked, nutritionDb);
  const shrimpAfter = resChecked.sections.find((s) => s.id === "freezer").items[0];
  assert.equal(shrimpAfter.effectiveQtyValue, 170);
  assert.equal(shrimpAfter.isDepleted, false);

  // Case B: gamberi marked depleted off-plan -> un-eaten dinner shows depleted warning
  const shrimpKey = getInventoryItemKey("freezer", inv.sections[1].items[0]);
  inv = applyInventoryAction(
    inv,
    { action: "mark_depleted", sectionId: "freezer", itemKey: shrimpKey },
    new Date("2026-12-09T12:00:00Z")
  );
  const resDepleted = reconcilePantry(inv, plan, feedback, nutritionDb);
  const warnings = computeMealPantryWarnings(plan, resDepleted, feedback, nutritionDb);
  assert.ok(warnings["giovedi-cena"]);
  assert.equal(warnings["giovedi-cena"].depletedCount, 1);
  assert.equal(
    warnings["giovedi-cena"].issuesByIngredient["Gamberi Smart surgelati"].kind,
    "depleted"
  );
});

test("Unconvertible items keep label with usedInMealsCount; fridge milk deducts before dispensa milk; riservati blocked", () => {
  const meal = {
    id: "venerdi-col",
    meal_type: "colazione",
    title: "Latte e composta",
    category: "Colazione",
    kcal: 300,
    macros: { carbs_g: 40, proteins_g: 10, fats_g: 8 },
    ingredients: [
      { name: "Latte parzialmente scremato", qty: "250ml", category: "latticini" },
      { name: "Composta / frutta cotta in vaschetta trasparente", qty: "100g", category: "dispensa" },
    ],
    recipe_steps: ["Versa"],
  };
  const plan = makePlan([
    makeDay("venerdi-2026-12-11", "2026-12-11", "Venerdì", meal),
  ]);
  const feedback = makeEmptyFeedback();
  feedback.eaten_meals["venerdi-col"] = {
    meal_id: "venerdi-col",
    date: "2026-12-11",
    meal_type: "colazione",
    title: "Latte e composta",
    eaten_at: "2026-12-11T08:00:00Z",
  };

  const inv = makeBaseInventory();
  const res = reconcilePantry(inv, plan, feedback, nutritionDb);
  const fridgeItems = res.sections.find((s) => s.id === "frigorifero").items;
  const dispensaItems = res.sections.find((s) => s.id === "dispensa").items;

  const fridgeMilk = fridgeItems.find((i) => i.item.name.includes("Latte"));
  const dispensaMilk = dispensaItems.find((i) => i.item.name.includes("Latte"));
  const composta = fridgeItems.find((i) => i.item.name.includes("Composta"));

  assert.equal(fridgeMilk.effectiveQtyValue, 750);
  assert.equal(dispensaMilk.effectiveQtyValue, 1000);
  assert.equal(composta.isDepleted, false);
  assert.equal(composta.usedInMealsCount, 1);

  assert.throws(
    () =>
      applyInventoryAction(inv, {
        action: "mark_depleted",
        sectionId: "riservati",
        itemKey: "riservati::salame regalo",
      }),
    /Sezione non modificabile/
  );
});

test("Cross-week feedback isolation: old-week eaten/disliked/consumed/notes do not leak onto new week with same meal.id", () => {
  const prevWeekMeal = {
    id: "martedi-colazione",
    date: "2026-12-01",
    meal_type: "colazione",
    title: "Porridge d'avena con latte e Kiwi",
    ingredients: [
      { name: "Fiocchi di avena", qty: "50g" },
      { name: "Latte parzialmente scremato", qty: "200ml" },
      { name: "Kiwi Sungold", qty: "120g" },
    ],
  };

  let fb = makeEmptyFeedback();
  fb = applyFeedbackAction(fb, "toggle_eaten", prevWeekMeal, new Date("2026-12-01T09:00:00Z"));
  fb = applyFeedbackAction(fb, "toggle_dislike", prevWeekMeal, new Date("2026-12-01T09:05:00Z"));
  fb = applyFeedbackAction(fb, "set_note", prevWeekMeal, new Date("2026-12-01T09:06:00Z"), undefined, "Nota vecchia");

  // Same meal_id on old date -> visible
  assert.ok(getEatenMealRecord(fb, "martedi-colazione", "2026-12-01"));
  assert.equal(getConsumedIngredientsForMeal(fb, "martedi-colazione", "2026-12-01").length, 3);
  assert.ok(getDislikedComboIdForMeal(fb, "martedi-colazione", "2026-12-01"));
  assert.equal(getMealNoteText(fb, "martedi-colazione", "2026-12-01"), "Nota vecchia");

  // Same meal_id on new week date (2026-12-08) -> completely clean, while disliked_combinations keeps cooldown
  assert.equal(getEatenMealRecord(fb, "martedi-colazione", "2026-12-08"), undefined);
  assert.deepEqual(getConsumedIngredientsForMeal(fb, "martedi-colazione", "2026-12-08"), []);
  assert.equal(getDislikedComboIdForMeal(fb, "martedi-colazione", "2026-12-08"), undefined);
  assert.equal(getMealNoteText(fb, "martedi-colazione", "2026-12-08"), "");
  assert.equal(fb.disliked_combinations.length, 1);

  // Reconciler must NOT deduct milk on 2026-12-08 from 2026-12-01 eaten record
  const plan = makePlan([
    makeDay("martedi-2026-12-08", "2026-12-08", "Martedì", makeShrimpMeal("martedi-cena"), {
      id: "martedi-colazione",
      meal_type: "colazione",
      title: "Cheerios e latte",
      category: "Colazione",
      kcal: 350,
      macros: { carbs_g: 50, proteins_g: 12, fats_g: 8 },
      ingredients: [{ name: "Latte parzialmente scremato", qty: "200ml", category: "latticini" }],
      recipe_steps: ["Versa"],
    }),
  ]);
  const inv = makeBaseInventory();
  inv.last_updated = "2026-11-30T10:00:00Z";
  const res = reconcilePantry(inv, plan, fb, nutritionDb);
  const fridgeMilk = res.sections.find((s) => s.id === "frigorifero").items.find((i) => i.item.name.includes("Latte"));
  assert.equal(fridgeMilk.effectiveQtyValue, 1000);
});
