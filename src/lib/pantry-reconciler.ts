import type {
  HouseholdInventoryData,
  InventoryItem,
  InventoryQtyUnit,
  InventorySection,
  InventoryStatus,
  Meal,
  MealFeedbackData,
  WeeklyPlanData,
} from "@/types/meal-plan";

export interface NutritionDbEntry {
  label?: string;
  aliases?: string[];
}

export interface NutritionDbLike {
  unit_equivalents_g?: Record<string, number>;
  items?: Record<string, NutritionDbEntry>;
}

export interface ParsedQuantity {
  value: number;
  unit: InventoryQtyUnit;
  approximate: boolean;
}

export interface AbsorbedMealInfo {
  mealId: string;
  title: string;
  date: string;
  qty: string;
}

export interface ReconciledInventoryItem {
  itemKey: string;
  sectionId: string;
  sectionLabel: string;
  item: InventoryItem;
  baseQtyLabel: string;
  effectiveQtyLabel: string;
  effectiveQtyValue: number | null;
  effectiveQtyUnit: InventoryQtyUnit | null;
  effectiveStatus: InventoryStatus;
  deductedAmount: number;
  deductedUnit: InventoryQtyUnit | null;
  deductedLabel: string | null;
  usedInMealsCount: number;
  isDepleted: boolean;
  depletedReason: "manual" | "consumed" | null;
  depletedAt?: string;
  isManualOverride: boolean;
  absorbedMeals: AbsorbedMealInfo[];
  isEditable: boolean;
}

export interface ReconciledSection {
  id: string;
  label: string;
  items: ReconciledInventoryItem[];
}

export interface ReconciledPantryResult {
  sections: ReconciledSection[];
  depletedItems: ReconciledInventoryItem[];
  activeCount: number;
  totalCount: number;
}

export type IngredientPantryIssueKind = "depleted" | "missing" | "low";

export interface IngredientPantryIssue {
  ingredientName: string;
  kind: IngredientPantryIssueKind;
  label: string;
  matchedItemName?: string;
}

export interface MealPantryWarning {
  mealId: string;
  missingCount: number;
  depletedCount: number;
  lowCount: number;
  issuesByIngredient: Record<string, IngredientPantryIssue>;
}

export type InventoryActionPayload =
  | {
      action: "mark_depleted";
      sectionId: string;
      itemKey: string;
      itemName?: string;
    }
  | {
      action: "restore_item";
      sectionId: string;
      itemKey: string;
      itemName?: string;
    }
  | {
      action: "update_item";
      sectionId: string;
      itemKey: string;
      itemName?: string;
      qtyText: string;
      status?: InventoryStatus;
      notes?: string;
    }
  | {
      action: "add_item";
      sectionId: string;
      name: string;
      qtyText: string;
      status?: InventoryStatus;
      notes?: string;
    }
  | {
      action: "force_deduct_meal";
      sectionId: string;
      itemKey: string;
      mealId: string;
    }
  | {
      action: "reset_override";
      sectionId: string;
      itemKey: string;
      itemName?: string;
    };

export const EDITABLE_SECTION_IDS = new Set([
  "frigorifero",
  "freezer",
  "dispensa",
  "casa_detersivi",
]);

export const FOOD_SECTION_IDS = new Set(["frigorifero", "freezer", "dispensa"]);

const DEFAULT_UNIT_EQUIVALENTS_G: Record<string, number> = {
  uova: 60,
  uovo: 60,
  pizza: 340,
  piadina: 60,
  fetta: 30,
  fette: 30,
  cucchiaio: 10,
  cucchiai: 10,
  cucchiaino: 5,
  cucchiaini: 5,
  "succo q.b.": 10,
  "q.b.": 5,
  mela: 150,
  mele: 150,
  kiwi: 85,
  clementina: 75,
  clementine: 75,
  mandarino: 75,
  mandarini: 75,
  arancia: 160,
  arance: 160,
  carota: 80,
  carote: 80,
  patata: 120,
  patate: 120,
  cipolla: 100,
  cipolle: 100,
  finocchio: 350,
  finocchi: 350,
  limone: 100,
  limoni: 100,
  pera: 150,
  pere: 150,
  banana: 120,
  banane: 120,
  zucchina: 150,
  zucchine: 150,
  cespo: 350,
  panetto: 100,
};

const TRIVIAL_CONDIMENTS = new Set([
  "acqua",
  "sale",
  "sale iodato",
  "sale iodato grosso",
  "pepe",
  "pepe verde",
  "pepe nero",
  "peperoncino",
  "spezie",
  "erbe aromatiche",
  "q b",
  "succo di limone",
  "limone",
  "limone fresco",
  "origano",
  "rosmarino",
  "prezzemolo",
  "aglio",
  "cannella",
  "curcuma",
  "curry",
  "paprika",
  "paprika dolce",
  "cumino",
  "semi di finocchio",
  "noce moscata",
  "noci moscate",
  "zenzero",
  "aceto",
  "aceto balsamico",
  "eritritolo",
  "bicarbonato",
  "lievito",
]);

function isTrivialSpiceOrCondiment(ingNorm: string): boolean {
  if (!ingNorm) return true;
  if (TRIVIAL_CONDIMENTS.has(ingNorm)) return true;
  const parts = ingNorm
    .split(/\s+(?:e|ed|o)\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 1 && parts.every((p) => TRIVIAL_CONDIMENTS.has(p));
}

const BRAND_STOPWORDS = new Set([
  "esselunga",
  "smart",
  "naturama",
  "equilibrio",
  "barilla",
  "conad",
  "coop",
  "lidl",
  "orogel",
  "garofalo",
  "ferrarini",
  "carapelli",
  "coricelli",
  "casa",
  "sterzing",
  "vipiteno",
  "caseificio",
  "pugliese",
  "rigoni",
  "asiago",
  "natu",
  "kikkoman",
  "maille",
  "cirio",
  "calve",
  "kania",
  "freshona",
  "divella",
  "nestle",
  "mocerino",
  "crownfield",
  "realforno",
  "koro",
  "molino",
  "rigamonti",
  "eridania",
  "vitasia",
  "bio",
  "biologico",
  "biologica",
  "biologiche",
  "fresco",
  "fresca",
  "freschi",
  "fresche",
  "confezionato",
  "confezionata",
  "confezionati",
  "confezionate",
  "surgelato",
  "surgelata",
  "surgelati",
  "surgelate",
  "naturale",
  "classico",
  "classica",
  "extra",
  "alta",
  "qualita",
  "dop",
  "uht",
  "intero",
  "intera",
  "parzialmente",
  "scremato",
  "parz",
  "rete",
  "vaschetta",
  "sacchetto",
  "blu",
  "aperto",
  "aperta",
  "sfuso",
  "sfuse",
  "sfusi",
  "allevamento",
  "aperto",
  "allevato",
  "sgusciati",
  "sgusciate",
  "scottati",
  "indopacifici",
  "tostati",
  "tostate",
  "italiano",
  "italiana",
  "potere",
  "benessere",
  "virtu",
  "leggerezza",
  "oro",
  "verde",
  "verdi",
  "rosso",
  "rosse",
  "giallo",
  "gialle",
  "gialla",
  "bianco",
  "bianca",
  "bianchi",
  "dorate",
  "dorata",
  "fuji",
  "sungold",
  "mini",
  "petto",
  "petti",
  "filetto",
  "filetti",
  "fettina",
  "fettine",
  "trancio",
  "tranci",
  "cubetti",
  "macinato",
  "spicchi",
  "per",
  "con",
  "senza",
  "alla",
  "alle",
  "agli",
  "del",
  "della",
  "delle",
  "dei",
  "al",
  "ai",
  "di",
  "da",
  "in",
  "e",
  "ed",
  "il",
  "la",
  "lo",
  "i",
  "le",
  "gli",
]);

const MODIFIER_CONFLICT_WORDS = [
  "secchi",
  "secche",
  "secco",
  "secca",
  "passata",
  "conserva",
  "salsa",
  "crema",
  "burro",
  "aceto",
  "olio",
  "farina",
  "amido",
  "succo",
  "bevanda",
  "cioccolato",
  "muesli",
  "biscotti",
  "confettura",
  "marmellata",
  "composta",
  "tonno",
  "zuppa",
  "polenta",
];

export function normalizeFoodText(raw: string): string {
  return String(raw || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’'`]/g, " ")
    .replace(/[^a-z0-9\s%]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function getRomeDateString(date: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Rome",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function getInventoryItemKey(
  sectionId: string,
  item: Pick<InventoryItem, "id" | "name">
): string {
  if (item.id && item.id.trim()) {
    return item.id.trim();
  }
  return `${sectionId}::${normalizeFoodText(item.name)}`;
}

function parseNumberIt(raw: string): number {
  return parseFloat(raw.replace(",", "."));
}

function splitTopLevelPlus(raw: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "(") {
      depth += 1;
      current += ch;
    } else if (ch === ")") {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (ch === "+" && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function toBaseUnit(
  value: number,
  unitRaw: string
): { value: number; unit: "g" | "ml" } {
  const u = unitRaw.toLowerCase();
  if (u === "kg") return { value: value * 1000, unit: "g" };
  if (u === "l") return { value: value * 1000, unit: "ml" };
  return { value, unit: u === "ml" ? "ml" : "g" };
}

function parseMassOrVolumeExpr(
  expr: string,
  approxHint: boolean
): ParsedQuantity | null {
  const lower = expr.toLowerCase();
  const approx = approxHint || lower.includes("~");

  // 1. Range (including mixed units like "~500 g - 1 kg" or "~300-400 g")
  const rangeMass = lower.match(
    /(?:~)?(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)?\s*[-–]\s*(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b/i
  );
  if (rangeMass) {
    const rightUnit = rangeMass[4].toLowerCase();
    const leftUnit = (rangeMass[2] || rightUnit).toLowerCase();
    const lo = toBaseUnit(parseNumberIt(rangeMass[1]), leftUnit);
    const hi = toBaseUnit(parseNumberIt(rangeMass[3]), rightUnit);
    if (lo.unit === hi.unit) {
      return {
        value: Math.round((lo.value + hi.value) / 2),
        unit: lo.unit,
        approximate: true,
      };
    }
  }

  // 2. Multipack: "4 × 100 g" or "6 × 1 L"
  const multiMatch = lower.match(
    /(\d+)\s*[×x]\s*(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b/i
  );
  if (multiMatch) {
    const count = parseInt(multiMatch[1], 10);
    const per = parseNumberIt(multiMatch[2]);
    const base = toBaseUnit(count * per, multiMatch[3]);
    return { value: Math.round(base.value), unit: base.unit, approximate: approx };
  }

  // 3. Single mass/volume: "400 g", "1,4 kg", "315g", "1 L"
  const directMass = lower.match(/(?:~)?(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b/i);
  if (directMass) {
    const base = toBaseUnit(parseNumberIt(directMass[1]), directMass[2]);
    return { value: Math.round(base.value), unit: base.unit, approximate: approx };
  }

  return null;
}

function parseSingleMassOrVolume(fragment: string): ParsedQuantity | null {
  const approx = fragment.includes("~");
  const lower = fragment.toLowerCase();
  const beforeParen = lower.split("(")[0];
  const parenMatches = Array.from(lower.matchAll(/\(([^)]+)\)/g));

  // 1. Explicit parenthesized sgocciolato / netto weight (only when beforeParen isn't already sgocciolato)
  if (!beforeParen.includes("sgocciolato")) {
    for (const m of parenMatches) {
      const inside = m[1];
      if (inside.includes("sgocciolato") || inside.includes("netto")) {
        const parsedInside = parseMassOrVolumeExpr(inside, approx);
        if (parsedInside) return parsedInside;
      }
    }
  }

  // 2. Leading mass/volume expression BEFORE parenthesis (prevents "400 g (4 × 100 g)" -> 100 g)
  const leadingMass = parseMassOrVolumeExpr(beforeParen, approx);
  if (leadingMass) {
    return leadingMass;
  }

  // 3. Percentage applied to a stated container size: "vasetto da 500 g aperto, ~50-60%"
  const pctMatch = lower.match(
    /(?:~)?(\d+(?:[.,]\d+)?)(?:\s*[-–]\s*(\d+(?:[.,]\d+)?))?\s*%/
  );
  const containerMatch = lower.match(
    /(?:da|vaso|vasetto|bottiglia|busta|pacco|sacco|scatola|vaschetta)\s*(?:da\s*)?(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b/
  );
  if (pctMatch && containerMatch) {
    const p1 = parseNumberIt(pctMatch[1]);
    const p2 = pctMatch[2] ? parseNumberIt(pctMatch[2]) : p1;
    const pct = (p1 + p2) / 2;
    const base = toBaseUnit(parseNumberIt(containerMatch[1]), containerMatch[2]);
    return {
      value: Math.round((base.value * pct) / 100),
      unit: base.unit,
      approximate: true,
    };
  }

  // 4. Parenthesized mass/range/multipack when beforeParen had no explicit mass/volume
  // e.g. "1 busta integra (500 g)", "1 barattolo pieno (~350 g)", "1 aperta (~50-70 g)", "1 porzione (~350 g)"
  for (const m of parenMatches) {
    const inside = m[1];
    if (
      inside.includes("da ") ||
      inside.includes("aperta") ||
      inside.includes("aperto") ||
      inside.includes("vaso ") ||
      inside.includes("vasetto ") ||
      inside.includes("bottiglia ") ||
      inside.includes("busta ") ||
      inside.includes("pacco ") ||
      inside.includes("sacco ") ||
      inside.includes("vaschetta ") ||
      inside.includes("lattina ")
    ) {
      continue;
    }
    const parsedInside = parseMassOrVolumeExpr(inside, approx);
    if (parsedInside) return parsedInside;
  }

  // 5. Count-based items: "6 uova", "4 frutti", "2-3 kiwi", "3 grandi + 1 piccolo", "19 pods"
  const countRange = beforeParen.match(
    /(?:~)?(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)\s*(uova|uovo|frutti|frutto|kiwi|carote|carota|patate|patata|cipolle|cipolla|mele|mela|limoni|limone|pods|pz|pezzi|pezzo|biscotti)\b/
  );
  if (countRange) {
    const mid = (parseNumberIt(countRange[1]) + parseNumberIt(countRange[2])) / 2;
    return { value: Math.round(mid * 10) / 10, unit: "pz", approximate: true };
  }

  const countSingle = beforeParen.match(
    /(?:~)?(\d+(?:[.,]\d+)?)\s*(uova|uovo|frutti|frutto|kiwi|carote|carota|patate|patata|cipolle|cipolla|mele|mela|limoni|limone|grandi|piccolo|piccoli|cespo|cespi|pods|pz|pezzi|pezzo|biscotti|fette|fetta|pizza|pizze|bustina|bustine|porzione|porzioni)\b/
  );
  if (countSingle) {
    return { value: parseNumberIt(countSingle[1]), unit: "pz", approximate: approx };
  }

  // 6. "1 brick (in frigo)" or "1 brick chiuso (1 L)"
  if (beforeParen.includes("brick")) {
    const bMatch = beforeParen.match(/(\d+(?:[.,]\d+)?)\s*brick/);
    const bricks = bMatch ? parseNumberIt(bMatch[1]) : 1;
    const lInside = lower.match(/(\d+(?:[.,]\d+)?)\s*l\b/);
    const mlPerBrick = lInside ? parseNumberIt(lInside[1]) * 1000 : 1000;
    return { value: Math.round(bricks * mlPerBrick), unit: "ml", approximate: approx };
  }

  // 7. Pure mass/volume anywhere outside "da X g aperta"
  if (!lower.includes("aperta") && !lower.includes("aperto")) {
    const anyMass = parseMassOrVolumeExpr(lower, approx);
    if (anyMass) return anyMass;
  }

  // 8. Fallback percentage without container size
  if (pctMatch) {
    const p1 = parseNumberIt(pctMatch[1]);
    const p2 = pctMatch[2] ? parseNumberIt(pctMatch[2]) : p1;
    return { value: Math.round((p1 + p2) / 2), unit: "pct", approximate: true };
  }

  return null;
}

export function parseQuantity(raw: string): ParsedQuantity | null {
  const cleaned = String(raw || "").trim();
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();
  if (lower === "finito" || lower === "esaurito" || lower === "0") {
    return { value: 0, unit: "g", approximate: false };
  }

  // Handle top-level "+" expressions like "1 tavoletta sigillata (100 g) + 1 aperta (~50-70 g)"
  // without splitting inside parentheses like "(2 pezzi: ~200 g in busta + ~300 g in pellicola)"
  const topParts = splitTopLevelPlus(cleaned);
  if (topParts.length > 1) {
    const parsedParts = topParts.map((p) => parseSingleMassOrVolume(p));
    const valid = parsedParts.filter((p): p is ParsedQuantity => p !== null);
    if (valid.length > 0 && valid.every((p) => p.unit === valid[0].unit)) {
      return {
        value: Math.round(valid.reduce((acc, p) => acc + p.value, 0) * 10) / 10,
        unit: valid[0].unit,
        approximate: valid.some((p) => p.approximate),
      };
    }
  }

  return parseSingleMassOrVolume(cleaned);
}

export function parseQuantityWithFallbackUnit(
  raw: string,
  fallbackUnit?: InventoryQtyUnit | null
): ParsedQuantity | null {
  const direct = parseQuantity(raw);
  if (direct) return direct;
  if (!fallbackUnit) return null;
  const bareNum = String(raw || "")
    .trim()
    .match(/^(~)?\s*(\d+(?:[.,]\d+)?)$/);
  if (!bareNum) return null;
  const val = parseNumberIt(bareNum[2]);
  return {
    value: fallbackUnit === "pz" ? Math.round(val * 10) / 10 : Math.round(val),
    unit: fallbackUnit,
    approximate: Boolean(bareNum[1]),
  };
}

function resolveUnitWeightGrams(
  text: string,
  unitEquivalents: Record<string, number>
): number | null {
  const norm = normalizeFoodText(text);
  const tokens = norm.split(" ");
  for (const tok of tokens) {
    if (unitEquivalents[tok] !== undefined) {
      return unitEquivalents[tok];
    }
  }
  for (const [k, v] of Object.entries(unitEquivalents)) {
    if (norm.includes(k)) return v;
  }
  return null;
}

export function convertQuantityToTargetUnit(
  sourceQtyStr: string,
  sourceName: string,
  targetUnit: InventoryQtyUnit,
  targetName: string,
  nutritionDb?: NutritionDbLike
): number | null {
  if (targetUnit === "pct") return null;
  const parsed = parseQuantity(sourceQtyStr);
  if (!parsed || parsed.unit === "pct") return null;

  if (parsed.unit === targetUnit) {
    return parsed.value;
  }

  // 1g <-> 1ml for household liquids/dairy
  if (
    (parsed.unit === "g" && targetUnit === "ml") ||
    (parsed.unit === "ml" && targetUnit === "g")
  ) {
    return parsed.value;
  }

  const equivalents: Record<string, number> = {
    ...DEFAULT_UNIT_EQUIVALENTS_G,
    ...(nutritionDb?.unit_equivalents_g || {}),
  };

  const weightG =
    resolveUnitWeightGrams(sourceName, equivalents) ??
    resolveUnitWeightGrams(targetName, equivalents) ??
    resolveUnitWeightGrams(sourceQtyStr, equivalents);

  if (!weightG || weightG <= 0) return null;

  if (parsed.unit === "pz" && (targetUnit === "g" || targetUnit === "ml")) {
    return Math.round(parsed.value * weightG);
  }
  if ((parsed.unit === "g" || parsed.unit === "ml") && targetUnit === "pz") {
    return Math.round((parsed.value / weightG) * 100) / 100;
  }

  return null;
}

export function formatQuantityLabel(
  value: number,
  unit: InventoryQtyUnit,
  approximate = false
): string {
  const rounded = unit === "pz" ? Math.round(value * 10) / 10 : Math.round(value);
  if (rounded <= 0) return "Finito";
  const prefix = approximate ? "~" : "";
  if (unit === "pct") return `${prefix}${rounded}%`;
  if (unit === "pz") {
    const unitLabel = rounded === 1 ? "pz" : "pz";
    return `${prefix}${rounded} ${unitLabel}`;
  }
  return `${prefix}${rounded} ${unit}`;
}

function getCoreTokens(raw: string): string[] {
  return normalizeFoodText(raw)
    .split(" ")
    .filter(
      (t) =>
        t.length >= 3 &&
        !BRAND_STOPWORDS.has(t) &&
        !/^\d+$/.test(t) &&
        !/^\d+(g|kg|ml|l)$/.test(t)
    );
}

function hasConflictingModifier(aNorm: string, bNorm: string): boolean {
  for (const mod of MODIFIER_CONFLICT_WORDS) {
    const re = new RegExp(`\\b${mod}\\b`);
    const inA = re.test(aNorm);
    const inB = re.test(bNorm);
    if (inA !== inB) {
      // Allow "salsa" <-> "conserva" equivalence when the other term is present (e.g. "Vasetto salsa/conserva artigianale")
      if (
        (mod === "salsa" || mod === "conserva") &&
        /\b(salsa|conserva)\b/.test(aNorm) &&
        /\b(salsa|conserva)\b/.test(bNorm)
      ) {
        continue;
      }
      return true;
    }
  }
  return false;
}

function buildAliasIndex(nutritionDb?: NutritionDbLike): Map<string, string> {
  const map = new Map<string, string>();
  const items = nutritionDb?.items || {};
  for (const [key, entry] of Object.entries(items)) {
    const normKey = normalizeFoodText(key);
    if (normKey) map.set(normKey, key);
    if (entry.label) {
      const nl = normalizeFoodText(entry.label);
      if (nl) map.set(nl, key);
    }
    for (const alias of entry.aliases || []) {
      const na = normalizeFoodText(alias);
      if (na) map.set(na, key);
    }
  }
  return map;
}

interface CandidateMatch {
  itemKey: string;
  sectionId: string;
  score: number;
}

function findMatchingInventoryEntries(
  ingredientName: string,
  entries: Array<{ itemKey: string; sectionId: string; item: InventoryItem }>,
  aliasIndex: Map<string, string>
): CandidateMatch[] {
  const ingNorm = normalizeFoodText(ingredientName);
  if (!ingNorm) return [];
  const ingDbKey = aliasIndex.get(ingNorm);
  const ingTokens = getCoreTokens(ingredientName);

  const matches: CandidateMatch[] = [];

  for (const entry of entries) {
    if (!FOOD_SECTION_IDS.has(entry.sectionId)) continue;
    const itemNorm = normalizeFoodText(entry.item.name);
    if (!itemNorm) continue;

    // 1. Exact normalized match
    if (ingNorm === itemNorm) {
      matches.push({ itemKey: entry.itemKey, sectionId: entry.sectionId, score: 100 });
      continue;
    }

    // 2. Shared nutrition_db key match (skip if specific variant mismatch like Tortiglioni vs Spaghetti)
    const itemDbKey = aliasIndex.get(itemNorm);
    if (ingDbKey && itemDbKey && ingDbKey === itemDbKey) {
      // If both names contain specific pasta/rice shapes that disagree, prefer exact or skip cross-shape match
      const pastaShapes = ["tortiglioni", "spaghetti", "penne", "fettuccine", "fusilli", "pasta corta"];
      const ingShape = pastaShapes.find((s) => ingNorm.includes(s));
      const itemShape = pastaShapes.find((s) => itemNorm.includes(s));
      if (ingShape && itemShape && ingShape !== itemShape) {
        continue;
      }
      const riceShapes = ["carnaroli", "arborio", "parboiled", "basmati"];
      const ingRice = riceShapes.find((s) => ingNorm.includes(s));
      const itemRice = riceShapes.find((s) => itemNorm.includes(s));
      if (ingRice && itemRice && ingRice !== itemRice) {
        continue;
      }
      matches.push({ itemKey: entry.itemKey, sectionId: entry.sectionId, score: 85 });
      continue;
    }

    // 3. Safe core-token overlap
    if (ingTokens.length === 0) continue;
    if (hasConflictingModifier(ingNorm, itemNorm)) continue;

    const itemTokens = getCoreTokens(entry.item.name);
    if (itemTokens.length === 0) continue;

    const itemTokenSet = new Set(itemTokens);
    const overlap = ingTokens.filter(
      (t) =>
        itemTokenSet.has(t) ||
        itemTokens.some(
          (it) =>
            (t.length >= 4 && it.startsWith(t.slice(0, -1))) ||
            (it.length >= 4 && t.startsWith(it.slice(0, -1)))
        )
    );

    if (overlap.length === 0) continue;

    const ratio = overlap.length / Math.min(ingTokens.length, itemTokens.length);
    if (
      overlap.length === ingTokens.length ||
      (overlap.length >= 2 && ratio >= 0.66) ||
      (ingTokens.length === 1 && ratio === 1 && ingTokens[0].length >= 4)
    ) {
      const score = 50 + overlap.length * 10;
      matches.push({ itemKey: entry.itemKey, sectionId: entry.sectionId, score });
    }
  }

  const sectionPriority: Record<string, number> = {
    frigorifero: 0,
    freezer: 1,
    dispensa: 2,
  };

  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return (sectionPriority[a.sectionId] ?? 9) - (sectionPriority[b.sectionId] ?? 9);
  });

  // Keep top-tier matches, and when topScore >= 85 keep all DB-alias matches (>= 85)
  // so an active equivalent brand remains visible even if an older brand is depleted.
  if (matches.length === 0) return [];
  const topScore = matches[0].score;
  const minScore = topScore >= 85 ? 85 : topScore - 5;
  return matches.filter((m) => m.score >= minScore);
}

interface ConsumedMealEvent {
  mealId: string;
  date: string;
  title: string;
  eatenAt?: string;
  ingredientName: string;
  ingredientQty: string;
}

function collectConsumedMealEvents(
  plan: WeeklyPlanData,
  feedback: MealFeedbackData,
  inventoryLastUpdated: string
): ConsumedMealEvent[] {
  const events: ConsumedMealEvent[] = [];
  const invDate = (inventoryLastUpdated || "").slice(0, 10);

  for (const day of plan.days || []) {
    const meals: Meal[] = Object.values(day.meals || {});
    for (const meal of meals) {
      if (!meal) continue;
      const datedKey = day.date ? `${day.date}::${meal.id}` : meal.id;
      const rawEaten = feedback.eaten_meals?.[datedKey] ?? feedback.eaten_meals?.[meal.id];
      const eatenRec =
        rawEaten && (!rawEaten.date || !day.date || rawEaten.date === day.date)
          ? rawEaten
          : undefined;
      const legacyConsumed =
        !rawEaten || !day.date || rawEaten.date === day.date
          ? feedback.consumed_ingredients?.[meal.id]
          : undefined;
      const consumedList = eatenRec
        ? meal.ingredients.map((i) => i.name)
        : feedback.consumed_ingredients?.[datedKey] ?? legacyConsumed ?? [];

      if (consumedList.length === 0) continue;

      // Ignore events strictly older than inventory snapshot date, or eaten before snapshot timestamp on the same date
      if (invDate && day.date < invDate) {
        continue;
      }
      if (eatenRec?.eaten_at && inventoryLastUpdated && eatenRec.eaten_at <= inventoryLastUpdated) {
        continue;
      }

      for (const ing of meal.ingredients) {
        if (!consumedList.includes(ing.name)) continue;
        events.push({
          mealId: meal.id,
          date: day.date,
          title: meal.title,
          eatenAt: eatenRec?.eaten_at,
          ingredientName: ing.name,
          ingredientQty: ing.qty,
        });
      }
    }
  }

  return events;
}

export function reconcilePantry(
  inventory: HouseholdInventoryData,
  plan: WeeklyPlanData,
  feedback: MealFeedbackData,
  nutritionDb?: NutritionDbLike
): ReconciledPantryResult {
  const aliasIndex = buildAliasIndex(nutritionDb);
  const events = collectConsumedMealEvents(
    plan,
    feedback,
    inventory.last_updated || ""
  );

  // Flatten items with stable keys
  const flatEntries: Array<{
    itemKey: string;
    sectionId: string;
    sectionLabel: string;
    item: InventoryItem;
  }> = [];

  for (const sec of inventory.sections || []) {
    for (const item of sec.items || []) {
      flatEntries.push({
        itemKey: getInventoryItemKey(sec.id, item),
        sectionId: sec.id,
        sectionLabel: sec.label,
        item,
      });
    }
  }

  // Initialize mutable state per item
  type ItemTrackState = {
    entry: (typeof flatEntries)[number];
    isManuallyDepleted: boolean;
    isManualOverride: boolean;
    effectiveDate: string | null;
    overrideUpdatedAt: string | null;
    baseQtyLabel: string;
    parsedBase: ParsedQuantity | null;
    remainingValue: number | null;
    deductedAmount: number;
    usedInMeals: Set<string>;
    absorbedMeals: AbsorbedMealInfo[];
    effectiveStatus: InventoryStatus;
    depletedAt?: string;
  };

  const trackMap = new Map<string, ItemTrackState>();
  for (const entry of flatEntries) {
    const mo = entry.item.manual_override;
    const isManuallyDepleted = Boolean(entry.item.depleted || mo?.depleted);
    const isManualOverride = Boolean(mo);
    const fallbackUnit =
      entry.item.qty_unit ?? parseQuantity(entry.item.qty)?.unit ?? null;
    const baseQtyLabel = mo ? mo.qty_text : entry.item.qty;
    const parsedBase = isManuallyDepleted
      ? { value: 0, unit: "g" as InventoryQtyUnit, approximate: false }
      : mo?.qty_value != null && mo?.qty_unit
      ? { value: mo.qty_value, unit: mo.qty_unit, approximate: false }
      : mo
      ? parseQuantityWithFallbackUnit(baseQtyLabel, fallbackUnit)
      : parseQuantity(baseQtyLabel);

    trackMap.set(entry.itemKey, {
      entry,
      isManuallyDepleted,
      isManualOverride,
      effectiveDate: mo?.effective_date ?? null,
      overrideUpdatedAt: mo?.updated_at ?? null,
      baseQtyLabel,
      parsedBase,
      remainingValue: parsedBase ? parsedBase.value : null,
      deductedAmount: 0,
      usedInMeals: new Set(),
      absorbedMeals: [],
      effectiveStatus: mo?.status || entry.item.status || "disponibile",
      depletedAt: entry.item.depleted_at || (mo?.depleted ? mo.updated_at : undefined),
    });
  }

  // Sort candidates prioritizing da_smaltire within same match tier
  const statusPriority: Record<string, number> = {
    da_smaltire: 0,
    in_esaurimento: 1,
    disponibile: 2,
    riservato: 3,
  };

  for (const ev of events) {
    const rawMatches = findMatchingInventoryEntries(
      ev.ingredientName,
      flatEntries,
      aliasIndex
    );
    if (rawMatches.length === 0) continue;

    // Sort matches: highest match score, active before manually depleted, fridge->freezer->dispensa, da_smaltire first
    const sortedMatches = [...rawMatches].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const ta = trackMap.get(a.itemKey)!;
      const tb = trackMap.get(b.itemKey)!;
      if (ta.isManuallyDepleted !== tb.isManuallyDepleted) {
        return ta.isManuallyDepleted ? 1 : -1;
      }
      const spA = statusPriority[ta.effectiveStatus] ?? 2;
      const spB = statusPriority[tb.effectiveStatus] ?? 2;
      if (spA !== spB) return spA - spB;
      return 0;
    });

    const extraDeductedMap = inventory.extra_deducted_meals || {};
    let remainingToDeductInSourceUnits: number | null = null;
    let allocatedToActive = false;

    for (const m of sortedMatches) {
      const track = trackMap.get(m.itemKey)!;

      // Case 1: Manually depleted -> absorb meal cleanly without going negative
      if (track.isManuallyDepleted) {
        if (!allocatedToActive) {
          track.absorbedMeals.push({
            mealId: ev.mealId,
            title: ev.title,
            date: ev.date,
            qty: ev.ingredientQty,
          });
        }
        continue;
      }

      // Case 2: Manual partial override -> absorb meals before effective_date (or same-day before update timestamp) unless forced
      if (track.isManualOverride && track.effectiveDate) {
        const isForced = Boolean(extraDeductedMap[m.itemKey]?.includes(ev.mealId));
        const isBeforeOverride =
          ev.date < track.effectiveDate ||
          (ev.date === track.effectiveDate &&
            (!ev.eatenAt ||
              !track.overrideUpdatedAt ||
              ev.eatenAt <= track.overrideUpdatedAt));
        if (isBeforeOverride && !isForced) {
          track.absorbedMeals.push({
            mealId: ev.mealId,
            title: ev.title,
            date: ev.date,
            qty: ev.ingredientQty,
          });
          allocatedToActive = true;
          break;
        }
      }

      // Case 3: Deduct convertible quantity or increment usage counter
      if (track.parsedBase && track.parsedBase.unit !== "pct" && track.remainingValue !== null) {
        const converted = convertQuantityToTargetUnit(
          ev.ingredientQty,
          ev.ingredientName,
          track.parsedBase.unit,
          track.entry.item.name,
          nutritionDb
        );

        if (converted !== null && converted > 0) {
          const needed: number =
            remainingToDeductInSourceUnits !== null
              ? remainingToDeductInSourceUnits
              : converted;

          if (track.remainingValue <= 0) {
            continue;
          }

          const usedHere: number = Math.min(track.remainingValue, needed);
          track.remainingValue = Math.round((track.remainingValue - usedHere) * 10) / 10;
          track.deductedAmount = Math.round((track.deductedAmount + usedHere) * 10) / 10;
          track.usedInMeals.add(ev.mealId);
          allocatedToActive = true;

          const leftover: number = needed - usedHere;
          if (leftover > 0.5) {
            remainingToDeductInSourceUnits = leftover;
            continue;
          }
          break;
        }
      }

      // Unconvertible item (e.g., "~50% vaschetta", "scorta completa"): do not zero out
      track.usedInMeals.add(ev.mealId);
      allocatedToActive = true;
      break;
    }
  }

  // Build output sections & depleted list
  const sectionsOut: ReconciledSection[] = [];
  const depletedItems: ReconciledInventoryItem[] = [];
  let activeCount = 0;

  for (const sec of inventory.sections || []) {
    const activeItems: ReconciledInventoryItem[] = [];

    for (const item of sec.items || []) {
      const key = getInventoryItemKey(sec.id, item);
      const track = trackMap.get(key)!;
      const isEditable = EDITABLE_SECTION_IDS.has(sec.id);

      let isDepleted = track.isManuallyDepleted;
      let depletedReason: "manual" | "consumed" | null = track.isManuallyDepleted
        ? "manual"
        : null;

      let effectiveQtyLabel = track.baseQtyLabel;
      let effectiveQtyValue = track.remainingValue;
      const effectiveQtyUnit = track.parsedBase?.unit ?? null;
      let effectiveStatus = track.effectiveStatus;

      if (
        !isDepleted &&
        track.parsedBase &&
        track.parsedBase.unit !== "pct" &&
        track.remainingValue !== null
      ) {
        const dustThreshold =
          track.parsedBase.unit === "g" || track.parsedBase.unit === "ml" ? 5 : 0.1;

        if (track.deductedAmount > 0 && track.remainingValue <= dustThreshold) {
          isDepleted = true;
          depletedReason = "consumed";
          effectiveQtyValue = 0;
          effectiveQtyLabel = "Finito";
        } else if (track.deductedAmount > 0) {
          effectiveQtyLabel = formatQuantityLabel(
            track.remainingValue,
            track.parsedBase.unit,
            track.parsedBase.approximate || track.isManualOverride
          );
          if (
            track.parsedBase.value > 0 &&
            track.remainingValue / track.parsedBase.value <= 0.25 &&
            effectiveStatus === "disponibile"
          ) {
            effectiveStatus = "in_esaurimento";
          }
        } else if (
          track.isManualOverride &&
          /^\s*(~)?\d+(?:[.,]\d+)?\s*$/.test(track.baseQtyLabel)
        ) {
          effectiveQtyLabel = formatQuantityLabel(
            track.remainingValue,
            track.parsedBase.unit,
            track.parsedBase.approximate
          );
        }
      } else if (isDepleted) {
        effectiveQtyValue = 0;
        effectiveQtyLabel = "Finito";
      }

      const deductedLabel =
        track.deductedAmount > 0 && track.parsedBase
          ? `-${formatQuantityLabel(track.deductedAmount, track.parsedBase.unit, false)} da pasti`
          : null;

      const reconciledItem: ReconciledInventoryItem = {
        itemKey: key,
        sectionId: sec.id,
        sectionLabel: sec.label,
        item,
        baseQtyLabel: track.baseQtyLabel,
        effectiveQtyLabel,
        effectiveQtyValue,
        effectiveQtyUnit,
        effectiveStatus,
        deductedAmount: track.deductedAmount,
        deductedUnit: track.parsedBase?.unit ?? null,
        deductedLabel,
        usedInMealsCount: track.usedInMeals.size,
        isDepleted,
        depletedReason,
        depletedAt: track.depletedAt,
        isManualOverride: track.isManualOverride,
        absorbedMeals: track.absorbedMeals,
        isEditable,
      };

      if (isDepleted) {
        depletedItems.push(reconciledItem);
      } else {
        activeItems.push(reconciledItem);
        activeCount += 1;
      }
    }

    sectionsOut.push({
      id: sec.id,
      label: sec.label,
      items: activeItems,
    });
  }

  return {
    sections: sectionsOut,
    depletedItems,
    activeCount,
    totalCount: flatEntries.length,
  };
}

export function computeMealPantryWarnings(
  plan: WeeklyPlanData,
  reconciled: ReconciledPantryResult,
  feedback: MealFeedbackData,
  nutritionDb?: NutritionDbLike
): Record<string, MealPantryWarning> {
  const aliasIndex = buildAliasIndex(nutritionDb);
  const activeEntries = reconciled.sections.flatMap((sec) =>
    sec.items.map((r) => ({
      itemKey: r.itemKey,
      sectionId: r.sectionId,
      item: r.item,
      reconciled: r,
    }))
  );
  const depletedEntries = reconciled.depletedItems.map((r) => ({
    itemKey: r.itemKey,
    sectionId: r.sectionId,
    item: r.item,
    reconciled: r,
  }));
  const allEntries = [...activeEntries, ...depletedEntries];
  const byKey = new Map(allEntries.map((e) => [e.itemKey, e.reconciled]));

  const warnings: Record<string, MealPantryWarning> = {};

  for (const day of plan.days || []) {
    const meals: Meal[] = Object.values(day.meals || {});
    for (const meal of meals) {
      if (!meal || meal.is_free_meal) continue;
      const datedKey = day.date ? `${day.date}::${meal.id}` : meal.id;
      const rawEaten = feedback.eaten_meals?.[datedKey] ?? feedback.eaten_meals?.[meal.id];
      if (rawEaten && (!rawEaten.date || !day.date || rawEaten.date === day.date)) continue;

      const issuesByIngredient: Record<string, IngredientPantryIssue> = {};
      let missingCount = 0;
      let depletedCount = 0;
      let lowCount = 0;

      for (const ing of meal.ingredients || []) {
        const ingNorm = normalizeFoodText(ing.name);
        if (!ingNorm || isTrivialSpiceOrCondiment(ingNorm)) continue;

        const matches = findMatchingInventoryEntries(
          ing.name,
          allEntries,
          aliasIndex
        );

        if (matches.length === 0) {
          issuesByIngredient[ing.name] = {
            ingredientName: ing.name,
            kind: "missing",
            label: "Non in dispensa",
          };
          missingCount += 1;
          continue;
        }

        const activeMatches = matches
          .map((m) => byKey.get(m.itemKey)!)
          .filter((r) => r && !r.isDepleted);

        if (activeMatches.length === 0) {
          const firstDepleted = byKey.get(matches[0].itemKey);
          issuesByIngredient[ing.name] = {
            ingredientName: ing.name,
            kind: "depleted",
            label: "Finito in dispensa",
            matchedItemName: firstDepleted?.item.name,
          };
          depletedCount += 1;
          continue;
        }

        // Check if convertible active total is significantly below required recipe qty
        const primary = activeMatches[0];
        if (
          primary.effectiveQtyValue !== null &&
          primary.effectiveQtyUnit &&
          primary.effectiveQtyUnit !== "pct"
        ) {
          const required = convertQuantityToTargetUnit(
            ing.qty,
            ing.name,
            primary.effectiveQtyUnit,
            primary.item.name,
            nutritionDb
          );
          if (required !== null && required > 0) {
            const availableSum = activeMatches.reduce((acc, r) => {
              if (r.effectiveQtyValue !== null && r.effectiveQtyUnit === primary.effectiveQtyUnit) {
                return acc + r.effectiveQtyValue;
              }
              return acc;
            }, 0);

            if (availableSum < required * 0.6) {
              issuesByIngredient[ing.name] = {
                ingredientName: ing.name,
                kind: "low",
                label: "Poco in dispensa",
                matchedItemName: primary.item.name,
              };
              lowCount += 1;
            }
          }
        }
      }

      if (missingCount > 0 || depletedCount > 0 || lowCount > 0) {
        warnings[meal.id] = {
          mealId: meal.id,
          missingCount,
          depletedCount,
          lowCount,
          issuesByIngredient,
        };
      }
    }
  }

  return warnings;
}

function findItemInInventory(
  sections: InventorySection[],
  sectionId: string,
  itemKey: string,
  itemName?: string
): { section: InventorySection; item: InventoryItem; index: number } | null {
  const sec = sections.find((s) => s.id === sectionId);
  if (!sec) return null;

  for (let i = 0; i < sec.items.length; i++) {
    const it = sec.items[i];
    if (getInventoryItemKey(sec.id, it) === itemKey) {
      return { section: sec, item: it, index: i };
    }
  }
  if (itemName) {
    const targetNorm = normalizeFoodText(itemName);
    for (let i = 0; i < sec.items.length; i++) {
      const it = sec.items[i];
      if (normalizeFoodText(it.name) === targetNorm) {
        return { section: sec, item: it, index: i };
      }
    }
  }
  return null;
}

export function applyInventoryAction(
  current: HouseholdInventoryData,
  payload: InventoryActionPayload,
  now: Date = new Date()
): HouseholdInventoryData {
  if (payload.sectionId === "riservati" || !EDITABLE_SECTION_IDS.has(payload.sectionId)) {
    throw new Error("Sezione non modificabile");
  }

  const nowIso = now.toISOString();
  const effectiveDate = getRomeDateString(now);

  const next: HouseholdInventoryData = {
    last_updated: current.last_updated,
    last_source: current.last_source,
    pending_deliveries: current.pending_deliveries
      ? [...current.pending_deliveries]
      : undefined,
    extra_deducted_meals: current.extra_deducted_meals
      ? Object.fromEntries(
          Object.entries(current.extra_deducted_meals).map(([k, v]) => [k, [...v]])
        )
      : undefined,
    sections: (current.sections || []).map((sec) => ({
      ...sec,
      items: (sec.items || []).map((it) => ({
        ...it,
        manual_override: it.manual_override ? { ...it.manual_override } : undefined,
      })),
    })),
  };

  if (payload.action === "add_item") {
    const cleanName = payload.name.trim();
    const cleanQty = payload.qtyText.trim() || "1 pz";
    if (!cleanName) {
      throw new Error("Nome prodotto obbligatorio");
    }

    let sec = next.sections.find((s) => s.id === payload.sectionId);
    if (!sec) {
      const labels: Record<string, string> = {
        frigorifero: "Frigorifero",
        freezer: "Freezer",
        dispensa: "Dispensa",
        casa_detersivi: "Casa e Detersivi",
      };
      sec = {
        id: payload.sectionId,
        label: labels[payload.sectionId] || payload.sectionId,
        items: [],
      };
      next.sections.push(sec);
    }

    const parsed = parseQuantity(cleanQty);
    const status: InventoryStatus =
      payload.status && payload.status !== "riservato" ? payload.status : "disponibile";

    const newItem: InventoryItem = {
      id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: cleanName,
      qty: cleanQty,
      status,
      ...(payload.notes?.trim() ? { notes: payload.notes.trim() } : {}),
      qty_value: parsed?.value ?? null,
      qty_unit: parsed?.unit ?? null,
      depleted: false,
      added_manually: true,
      manual_override: {
        qty_text: cleanQty,
        qty_value: parsed?.value ?? null,
        qty_unit: parsed?.unit ?? null,
        status,
        depleted: false,
        updated_at: nowIso,
        effective_date: effectiveDate,
      },
    };
    sec.items.unshift(newItem);
    return next;
  }

  const found = findItemInInventory(
    next.sections,
    payload.sectionId,
    payload.itemKey,
    "itemName" in payload ? payload.itemName : undefined
  );
  if (!found) {
    throw new Error("Prodotto non trovato in dispensa");
  }

  const { item } = found;
  const resolvedKey = getInventoryItemKey(payload.sectionId, item);

  if (payload.action === "mark_depleted") {
    item.depleted = true;
    item.depleted_at = nowIso;
    item.manual_override = {
      qty_text: "Finito",
      qty_value: 0,
      qty_unit: item.qty_unit ?? parseQuantity(item.qty)?.unit ?? "g",
      status: item.status === "riservato" ? "disponibile" : item.status,
      depleted: true,
      updated_at: nowIso,
      effective_date: effectiveDate,
    };
    return next;
  }

  if (payload.action === "restore_item") {
    item.depleted = false;
    delete item.depleted_at;
    const baseParsed = parseQuantity(item.qty);
    const restoredQty =
      baseParsed && baseParsed.value > 0
        ? item.qty
        : item.manual_override?.qty_text && item.manual_override.qty_text !== "Finito"
        ? item.manual_override.qty_text
        : item.qty;

    const parsedRestored = parseQuantity(restoredQty);
    item.manual_override = {
      qty_text: restoredQty,
      qty_value: parsedRestored?.value ?? null,
      qty_unit: parsedRestored?.unit ?? null,
      status: item.status === "riservato" ? "disponibile" : item.status,
      depleted: false,
      updated_at: nowIso,
      effective_date: effectiveDate,
    };
    return next;
  }

  if (payload.action === "update_item") {
    const cleanQty = payload.qtyText.trim();
    if (!cleanQty) {
      throw new Error("Quantità non valida");
    }
    const fallbackUnit =
      item.qty_unit ?? parseQuantity(item.qty)?.unit ?? null;
    const parsed = parseQuantityWithFallbackUnit(cleanQty, fallbackUnit);
    const isZero = parsed !== null && parsed.value <= 0;
    const wasBareNumber = /^\s*(~)?\d+(?:[.,]\d+)?\s*$/.test(cleanQty);
    const normalizedQtyText = isZero
      ? "Finito"
      : wasBareNumber && parsed
      ? formatQuantityLabel(parsed.value, parsed.unit, parsed.approximate)
      : cleanQty;
    const nextStatus: InventoryStatus =
      payload.status && payload.status !== "riservato"
        ? payload.status
        : item.status === "riservato"
        ? "disponibile"
        : item.status;

    item.status = nextStatus;
    if (payload.notes !== undefined) {
      const trimmedNotes = payload.notes.trim();
      if (trimmedNotes) {
        item.notes = trimmedNotes;
      } else {
        delete item.notes;
      }
    }

    if (isZero) {
      item.depleted = true;
      item.depleted_at = nowIso;
    } else {
      item.depleted = false;
      delete item.depleted_at;
    }

    item.manual_override = {
      qty_text: normalizedQtyText,
      qty_value: parsed?.value ?? null,
      qty_unit: parsed?.unit ?? null,
      status: nextStatus,
      depleted: isZero,
      updated_at: nowIso,
      effective_date: effectiveDate,
    };
    return next;
  }

  if (payload.action === "force_deduct_meal") {
    const map = next.extra_deducted_meals || {};
    const list = map[resolvedKey] || [];
    if (!list.includes(payload.mealId)) {
      map[resolvedKey] = [...list, payload.mealId];
    }
    next.extra_deducted_meals = map;
    return next;
  }

  if (payload.action === "reset_override") {
    item.depleted = false;
    delete item.depleted_at;
    delete item.manual_override;
    if (next.extra_deducted_meals) {
      delete next.extra_deducted_meals[resolvedKey];
    }
    return next;
  }

  return next;
}
