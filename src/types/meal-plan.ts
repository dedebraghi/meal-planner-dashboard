export interface MacroTarget {
  kcal: number;
  carbs_g: number;
  proteins_g: number;
  fats_g: number;
  fiber_g: number;
}

export interface Ingredient {
  name: string;
  qty: string;
  category?: "carne" | "pesce" | "latticini" | "frutta_verdura" | "dispensa" | "condimenti" | string;
  notes?: string;
}

export interface MealMacros {
  carbs_g: number;
  proteins_g: number;
  fats_g: number;
}

export interface Meal {
  id: string;
  meal_type: "colazione" | "pranzo" | "spuntino_pomeriggio" | "cena" | "dopocena";
  title: string;
  subtitle?: string;
  category: string;
  kcal: number;
  macros: MealMacros;
  ingredients: Ingredient[];
  recipe_steps?: string[];
  prep_time_min?: number;
  cook_time_min?: number;
  image_url?: string;
  is_free_meal?: boolean;
  notes?: string;
}

export type DayName = "Sabato" | "Domenica" | "Lunedì" | "Martedì" | "Mercoledì" | "Giovedì" | "Venerdì";

export interface DayPlan {
  id: string;
  day_name: DayName;
  date: string;
  daily_macros: {
    kcal: number;
    carbs_g: number;
    proteins_g: number;
    fats_g: number;
  };
  meals: {
    colazione: Meal;
    pranzo: Meal;
    spuntino_pomeriggio: Meal;
    cena: Meal;
    dopocena: Meal;
  };
}

export interface CartItem {
  name: string;
  qty: string;
  estimated_eur?: number;
}

export interface CartGroupedItem {
  category: string;
  items: CartItem[];
}

export interface CartSummary {
  total_estimated_eur: number;
  items_count: number;
  cart_url: string;
  last_updated: string;
  store: string;
  grouped_items?: CartGroupedItem[];
}

export type InventoryStatus = "disponibile" | "da_smaltire" | "in_esaurimento" | "riservato";

export interface InventoryItem {
  name: string;
  qty: string;
  status: InventoryStatus;
  notes?: string;
}

export interface InventorySection {
  id: string;
  label: string;
  items: InventoryItem[];
}

export interface PendingDelivery {
  order_number?: string;
  expected_date: string;
  store?: string;
  items: string[];
}

export interface HouseholdInventoryData {
  last_updated: string;
  last_source: string;
  pending_deliveries?: PendingDelivery[];
  sections: InventorySection[];
}

export interface WeeklyPlanData {
  week_id: string;
  week_start: string;
  week_end: string;
  macro_target: MacroTarget;
  cart_summary: CartSummary;
  days: DayPlan[];
}

export interface EatenMealRecord {
  meal_id: string;
  date: string;
  meal_type: Meal["meal_type"];
  title: string;
  eaten_at: string;
}

export interface DislikedCombination {
  id: string;
  label: string;
  concepts: string[];
  example_title: string;
  example_meal_id: string;
  rejection_count: number;
  cooldown_years: number;
  first_rejected_at: string;
  last_rejected_at: string;
  retest_after: string; // YYYY-MM-DD
}

export interface MealNoteRecord {
  meal_id: string;
  date: string;
  meal_type: Meal["meal_type"];
  title: string;
  text: string;
  updated_at: string;
}

export interface MealFeedbackData {
  last_updated: string;
  eaten_meals: Record<string, EatenMealRecord>;
  consumed_ingredients?: Record<string, string[]>; // meal_id -> consumed ingredient names
  disliked_combinations: DislikedCombination[];
  disliked_meal_ids: Record<string, string>; // meal_id -> combination id
  meal_notes?: Record<string, MealNoteRecord>; // "YYYY-MM-DD::meal_id" -> free-text user note
}
