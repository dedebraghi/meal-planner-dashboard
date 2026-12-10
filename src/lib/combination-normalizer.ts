import type {
  DislikedCombination,
  EatenMealRecord,
  Meal,
  MealFeedbackData,
} from "@/types/meal-plan";

export interface MinimalMealPayload {
  id: string;
  date?: string;
  meal_type: Meal["meal_type"];
  title: string;
  category?: string;
  ingredients: Array<{ name: string; qty?: string; category?: string }>;
}

export type FeedbackAction =
  | "toggle_eaten"
  | "toggle_dislike"
  | "toggle_ingredient"
  | "set_note";

export function getMealNoteKey(mealId: string, date?: string): string {
  return date ? `${date}::${mealId}` : mealId;
}

export function getEatenMealRecord(
  feedback: MealFeedbackData,
  mealId: string,
  date?: string
): EatenMealRecord | undefined {
  const datedKey = getMealNoteKey(mealId, date);
  const datedRec = feedback.eaten_meals?.[datedKey];
  if (datedRec) return datedRec;

  const legacyRec = feedback.eaten_meals?.[mealId];
  if (!legacyRec) return undefined;
  if (!date || !legacyRec.date || legacyRec.date === date) {
    return legacyRec;
  }
  return undefined;
}

export function getConsumedIngredientsForMeal(
  feedback: MealFeedbackData,
  mealId: string,
  date?: string
): string[] {
  const datedKey = getMealNoteKey(mealId, date);
  const datedList = feedback.consumed_ingredients?.[datedKey];
  if (datedList) return datedList;

  const legacyList = feedback.consumed_ingredients?.[mealId];
  if (!legacyList) return [];
  if (!date) return legacyList;

  const legacyEaten = feedback.eaten_meals?.[mealId];
  if (legacyEaten?.date && legacyEaten.date !== date) {
    return [];
  }
  return legacyList;
}

export function getDislikedComboIdForMeal(
  feedback: MealFeedbackData,
  mealId: string,
  date?: string
): string | undefined {
  const datedKey = getMealNoteKey(mealId, date);
  const datedComboId = feedback.disliked_meal_ids?.[datedKey];
  if (datedComboId) return datedComboId;

  const legacyComboId = feedback.disliked_meal_ids?.[mealId];
  if (!legacyComboId) return undefined;
  if (!date) return legacyComboId;

  const combo = feedback.disliked_combinations?.find((c) => c.id === legacyComboId);
  if (combo?.last_rejected_at && combo.last_rejected_at.slice(0, 10) === date) {
    return legacyComboId;
  }
  return undefined;
}

export function getMealNoteText(
  feedback: MealFeedbackData,
  mealId: string,
  date?: string
): string {
  const datedKey = getMealNoteKey(mealId, date);
  const datedNote = feedback.meal_notes?.[datedKey];
  if (datedNote?.text) return datedNote.text;

  const legacyNote = feedback.meal_notes?.[mealId];
  if (!legacyNote?.text) return "";
  if (!date || !legacyNote.date || legacyNote.date === date) {
    return legacyNote.text;
  }
  return "";
}

const BRAND_AND_FILLER_TOKENS = new Set([
  "orogel",
  "barilla",
  "esselunga",
  "smart",
  "equilibrio",
  "naturama",
  "fage",
  "total",
  "granarolo",
  "muller",
  "galbani",
  "vallelata",
  "rio",
  "mare",
  "findus",
  "bonduelle",
  "alpro",
  "noberasco",
  "de",
  "cecco",
  "voiello",
  "garofalo",
  "rummo",
  "mutti",
  "cirio",
  "polli",
  "alce",
  "nero",
  "coricelli",
  "eridania",
  "suzi",
  "wan",
  "fensi",
  "bio",
  "biologico",
  "biologica",
  "premium",
  "alta",
  "qualita",
  "classico",
  "classica",
  "dente",
  "fresco",
  "fresca",
  "freschi",
  "fresche",
  "surgelato",
  "surgelata",
  "surgelati",
  "surgelate",
  "scatola",
  "naturale",
  "cotto",
  "cotta",
  "cotti",
  "cotte",
  "lesso",
  "lessa",
  "grigliato",
  "grigliata",
  "vapore",
  "forno",
  "arrosto",
  "tritato",
  "tritata",
  "cubetti",
  "filetto",
  "filetti",
  "trancio",
  "tranci",
  "magro",
  "magra",
  "integrale",
  "integrali",
  "bianco",
  "bianca",
  "rosso",
  "rossa",
  "giallo",
  "gialla",
  "verde",
  "verdi",
  "crudo",
  "cruda",
  "con",
  "senza",
  "alla",
  "alle",
  "agli",
  "del",
  "della",
  "delle",
  "dei",
  "per",
  "in",
  "al",
  "ai",
  "di",
  "e",
  "ed",
  "il",
  "la",
  "lo",
  "i",
  "le",
  "gli",
  "un",
  "una",
  "uno",
]);

const TRIVIAL_CONDIMENTS = new Set([
  "olio",
  "olio evo",
  "olio extravergine",
  "sale",
  "pepe",
  "acqua",
  "limone",
  "succo di limone",
  "aceto",
  "spezie",
  "rosmarino",
  "basilico",
  "prezzemolo",
  "aglio",
  "origano",
  "cannella",
  "curcuma",
  "zenzero",
  "eritritolo",
  "dolcificante",
  "bicarbonato",
  "lievito",
]);

const CANONICAL_CONCEPTS: Array<{ pattern: RegExp; concept: string }> = [
  { pattern: /\b(zuppa|vellutata|minestrone|crema di)\b/i, concept: "zuppa" },
  {
    pattern:
      /\b(pasta|penne|spaghetti|fusilli|rigatoni|maccheroni|trofie|tagliatelle|mezze maniche|farfalle|linguine|orecchiette|gnocchi|vermicelli|noodles)\b/i,
    concept: "pasta",
  },
  { pattern: /\b(riso|basmati|arborio|venere|risotto)\b/i, concept: "riso" },
  { pattern: /\b(quinoa)\b/i, concept: "quinoa" },
  { pattern: /\b(cous\s?cous|bulgur)\b/i, concept: "cous cous" },
  { pattern: /\b(farro)\b/i, concept: "farro" },
  { pattern: /\b(avena|porridge|fiocchi d'avena)\b/i, concept: "avena" },
  {
    pattern: /\b(pane|fette biscottate|gallette|crackers|piadina|torta)\b/i,
    concept: "pane",
  },
  { pattern: /\b(patate|patata)\b/i, concept: "patate" },
  { pattern: /\b(pollo|petto di pollo)\b/i, concept: "pollo" },
  { pattern: /\b(tacchino|fesa di tacchino)\b/i, concept: "tacchino" },
  { pattern: /\b(manzo|vitello|carne rossa|hamburger)\b/i, concept: "manzo" },
  { pattern: /\b(prosciutto cotto)\b/i, concept: "prosciutto cotto" },
  { pattern: /\b(salmone)\b/i, concept: "salmone" },
  { pattern: /\b(tonno)\b/i, concept: "tonno" },
  { pattern: /\b(orata)\b/i, concept: "orata" },
  { pattern: /\b(branzino|spigola)\b/i, concept: "branzino" },
  { pattern: /\b(trota)\b/i, concept: "trota" },
  { pattern: /\b(merluzzo|nasello)\b/i, concept: "merluzzo" },
  { pattern: /\b(uova|uovo|albume|frittata|omelette)\b/i, concept: "uova" },
  { pattern: /\b(ceci|hummus)\b/i, concept: "ceci" },
  { pattern: /\b(lenticchie)\b/i, concept: "lenticchie" },
  { pattern: /\b(fagioli|cannellini|borlotti)\b/i, concept: "fagioli" },
  { pattern: /\b(piselli)\b/i, concept: "piselli" },
  { pattern: /\b(yogurt|skyr)\b/i, concept: "yogurt" },
  { pattern: /\b(latte)\b/i, concept: "latte" },
  { pattern: /\b(ricotta)\b/i, concept: "ricotta" },
  { pattern: /\b(mozzarella)\b/i, concept: "mozzarella" },
  { pattern: /\b(parmigiano|grana)\b/i, concept: "parmigiano" },
  { pattern: /\b(spinaci)\b/i, concept: "spinaci" },
  { pattern: /\b(zucchine|zucchina)\b/i, concept: "zucchine" },
  { pattern: /\b(broccoli|broccoletti)\b/i, concept: "broccoli" },
  { pattern: /\b(cavolfiore)\b/i, concept: "cavolfiore" },
  { pattern: /\b(finocchi|finocchio)\b/i, concept: "finocchi" },
  { pattern: /\b(verza|cavolo)\b/i, concept: "verza" },
  { pattern: /\b(carote|carota)\b/i, concept: "carote" },
  { pattern: /\b(pomodoro|pomodorini|passata|sugo)\b/i, concept: "pomodoro" },
  { pattern: /\b(melanzane|melanzana)\b/i, concept: "melanzane" },
  { pattern: /\b(peperoni|peperone)\b/i, concept: "peperoni" },
  { pattern: /\b(funghi)\b/i, concept: "funghi" },
  { pattern: /\b(zucca)\b/i, concept: "zucca" },
  { pattern: /\b(insalata|lattuga|rucola|valeriana|radicchio)\b/i, concept: "insalata" },
  { pattern: /\b(mandorle|noci|nocciole|frutta secca|anacardi|pistacchi)\b/i, concept: "frutta secca" },
  { pattern: /\b(mela|mele)\b/i, concept: "mela" },
  { pattern: /\b(kiwi)\b/i, concept: "kiwi" },
  { pattern: /\b(arancia|arance|mandarini|clementine)\b/i, concept: "agrumi" },
  { pattern: /\b(pera|pere)\b/i, concept: "pera" },
  { pattern: /\b(banana|banane)\b/i, concept: "banana" },
  { pattern: /\b(frutti di bosco|mirtilli|fragole|lamponi)\b/i, concept: "frutti di bosco" },
  { pattern: /\b(cioccolato|cacao)\b/i, concept: "cioccolato" },
  { pattern: /\b(miele|marmellata)\b/i, concept: "miele" },
];

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function capitalize(str: string): string {
  return str
    .split(" ")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
    .join(" ");
}

function fallbackConceptFromName(rawName: string): string | null {
  const norm = normalizeText(rawName);
  if (!norm || TRIVIAL_CONDIMENTS.has(norm)) return null;

  const words = norm
    .split(" ")
    .filter((w) => w.length > 2 && !BRAND_AND_FILLER_TOKENS.has(w) && !/^\d+$/.test(w));

  if (words.length === 0) return null;
  const candidate = words.slice(0, 2).join(" ");
  if (TRIVIAL_CONDIMENTS.has(candidate)) return null;
  return candidate;
}

export function extractMealCombination(meal: MinimalMealPayload): {
  id: string;
  label: string;
  concepts: string[];
} {
  const foundConcepts = new Set<string>();
  const sources = [
    meal.title,
    ...meal.ingredients.map((ing) => ing.name),
  ];

  for (const src of sources) {
    const norm = normalizeText(src);
    if (!norm || TRIVIAL_CONDIMENTS.has(norm)) continue;

    for (const entry of CANONICAL_CONCEPTS) {
      if (entry.pattern.test(norm)) {
        foundConcepts.add(entry.concept);
      }
    }
  }

  // Fallback to cleaned ingredient names if fewer than 2 canonical concepts matched
  if (foundConcepts.size < 2) {
    for (const ing of meal.ingredients) {
      const fb = fallbackConceptFromName(ing.name);
      if (fb) {
        foundConcepts.add(fb);
        if (foundConcepts.size >= 3) break;
      }
    }
  }

  if (foundConcepts.size === 0) {
    const fbTitle = fallbackConceptFromName(meal.title) || normalizeText(meal.title) || "piatto";
    foundConcepts.add(fbTitle);
  }

  // Keep up to 3 core concepts, sorted alphabetically for a deterministic, brand-agnostic ID
  const concepts = Array.from(foundConcepts).sort().slice(0, 3);
  const id = concepts.join("+");
  const label = concepts.map(capitalize).join(" + ");

  return { id, label, concepts };
}

export function addYearsIsoDate(baseDate: Date, years: number): string {
  const target = new Date(baseDate.getTime());
  target.setUTCFullYear(target.getUTCFullYear() + years);
  return target.toISOString().slice(0, 10);
}

export function isCombinationCurrentlyBlocked(
  combo: DislikedCombination,
  todayIso: string = new Date().toISOString().slice(0, 10)
): boolean {
  return combo.retest_after > todayIso;
}

export function applyFeedbackAction(
  current: MealFeedbackData,
  action: FeedbackAction,
  meal: MinimalMealPayload,
  now: Date = new Date(),
  ingredientName?: string,
  noteText?: string
): MealFeedbackData {
  const nowIso = now.toISOString();
  const todayIso = nowIso.slice(0, 10);

  const next: MealFeedbackData = {
    last_updated: nowIso,
    eaten_meals: { ...current.eaten_meals },
    consumed_ingredients: { ...(current.consumed_ingredients || {}) },
    disliked_combinations: current.disliked_combinations.map((c) => ({
      ...c,
      concepts: [...c.concepts],
    })),
    disliked_meal_ids: { ...current.disliked_meal_ids },
    meal_notes: { ...(current.meal_notes || {}) },
  };

  const mealDate = meal.date || todayIso;
  const datedKey = getMealNoteKey(meal.id, mealDate);

  if (action === "set_note") {
    const trimmed = (noteText ?? "").trim().slice(0, 1000);
    if (next.meal_notes) {
      if (trimmed.length === 0) {
        delete next.meal_notes[datedKey];
        if (next.meal_notes[meal.id]?.date === mealDate || !next.meal_notes[meal.id]?.date) {
          delete next.meal_notes[meal.id];
        }
      } else {
        next.meal_notes[datedKey] = {
          meal_id: meal.id,
          date: mealDate,
          meal_type: meal.meal_type,
          title: meal.title,
          text: trimmed,
          updated_at: nowIso,
        };
      }
    }
    return next;
  }

  if (action === "toggle_eaten") {
    const existingDated = next.eaten_meals[datedKey];
    const existingLegacy =
      next.eaten_meals[meal.id]?.date === mealDate || !next.eaten_meals[meal.id]?.date
        ? next.eaten_meals[meal.id]
        : undefined;

    if (existingDated || existingLegacy) {
      delete next.eaten_meals[datedKey];
      if (existingLegacy) {
        delete next.eaten_meals[meal.id];
      }
      if (next.consumed_ingredients) {
        delete next.consumed_ingredients[datedKey];
        if (existingLegacy || !next.eaten_meals[meal.id]) {
          delete next.consumed_ingredients[meal.id];
        }
      }
    } else {
      next.eaten_meals[datedKey] = {
        meal_id: meal.id,
        date: mealDate,
        meal_type: meal.meal_type,
        title: meal.title,
        eaten_at: nowIso,
      };
      if (next.consumed_ingredients) {
        next.consumed_ingredients[datedKey] = meal.ingredients.map((i) => i.name);
      }
    }
    return next;
  }

  if (action === "toggle_ingredient" && ingredientName) {
    const existingList = getConsumedIngredientsForMeal(next, meal.id, mealDate);
    const exists = existingList.includes(ingredientName);
    const updatedList = exists
      ? existingList.filter((name) => name !== ingredientName)
      : [...existingList, ingredientName];

    if (next.consumed_ingredients) {
      if (
        !next.eaten_meals[meal.id] ||
        next.eaten_meals[meal.id].date === mealDate
      ) {
        delete next.consumed_ingredients[meal.id];
      }
      if (updatedList.length === 0) {
        delete next.consumed_ingredients[datedKey];
      } else {
        next.consumed_ingredients[datedKey] = updatedList;
      }
    }

    const allIngredients = meal.ingredients.map((i) => i.name);
    const allConsumed =
      allIngredients.length > 0 &&
      allIngredients.every((name) => updatedList.includes(name));

    if (allConsumed) {
      next.eaten_meals[datedKey] = {
        meal_id: meal.id,
        date: mealDate,
        meal_type: meal.meal_type,
        title: meal.title,
        eaten_at: nowIso,
      };
    } else {
      delete next.eaten_meals[datedKey];
      if (next.eaten_meals[meal.id]?.date === mealDate) {
        delete next.eaten_meals[meal.id];
      }
    }
    return next;
  }

  // action === "toggle_dislike"
  const datedComboId = next.disliked_meal_ids[datedKey];
  const legacyComboId = getDislikedComboIdForMeal(next, meal.id, mealDate);
  const existingMealComboId = datedComboId || legacyComboId;

  if (existingMealComboId) {
    // Undo dislike on this specific meal instance
    delete next.disliked_meal_ids[datedKey];
    if (legacyComboId) {
      delete next.disliked_meal_ids[meal.id];
    }
    const idx = next.disliked_combinations.findIndex(
      (c) => c.id === existingMealComboId
    );
    if (idx !== -1) {
      const target = next.disliked_combinations[idx];
      if (target.rejection_count <= 1) {
        next.disliked_combinations.splice(idx, 1);
      } else {
        const decrementedCount = target.rejection_count - 1;
        const prevCooldownYears = Math.pow(2, decrementedCount - 1);
        next.disliked_combinations[idx] = {
          ...target,
          rejection_count: decrementedCount,
          cooldown_years: prevCooldownYears,
          retest_after: addYearsIsoDate(
            new Date(target.first_rejected_at),
            prevCooldownYears
          ),
        };
      }
    }
    return next;
  }

  // Add or escalate dislike for this abstract combination (1y -> 2y -> 4y -> 8y...)
  const combo = extractMealCombination(meal);
  next.disliked_meal_ids[datedKey] = combo.id;

  const existingIdx = next.disliked_combinations.findIndex(
    (c) => c.id === combo.id
  );

  if (existingIdx === -1) {
    next.disliked_combinations.push({
      id: combo.id,
      label: combo.label,
      concepts: combo.concepts,
      example_title: meal.title,
      example_meal_id: meal.id,
      rejection_count: 1,
      cooldown_years: 1,
      first_rejected_at: nowIso,
      last_rejected_at: nowIso,
      retest_after: addYearsIsoDate(now, 1),
    });
  } else {
    const existing = next.disliked_combinations[existingIdx];
    const newCount = existing.rejection_count + 1;
    const newCooldownYears = Math.pow(2, newCount - 1); // 1, 2, 4, 8...
    next.disliked_combinations[existingIdx] = {
      ...existing,
      rejection_count: newCount,
      cooldown_years: newCooldownYears,
      last_rejected_at: nowIso,
      retest_after: addYearsIsoDate(now, newCooldownYears),
      example_title: meal.title,
      example_meal_id: meal.id,
    };
  }

  return next;
}
