import nutritionDbJson from "@/data/nutrition_db.json";
import {
  HouseholdInventoryData,
  MealFeedbackData,
  WeeklyPlanData,
} from "@/types/meal-plan";
import {
  computeMealPantryWarnings,
  MealPantryWarning,
  NutritionDbLike,
  reconcilePantry,
  ReconciledPantryResult,
} from "./pantry-reconciler";

const nutritionDb = nutritionDbJson as unknown as NutritionDbLike;

export function reconcilePantryWithDb(
  inventory: HouseholdInventoryData,
  plan: WeeklyPlanData,
  feedback: MealFeedbackData
): ReconciledPantryResult {
  return reconcilePantry(inventory, plan, feedback, nutritionDb);
}

export function computeMealPantryWarningsWithDb(
  plan: WeeklyPlanData,
  reconciled: ReconciledPantryResult,
  feedback: MealFeedbackData
): Record<string, MealPantryWarning> {
  return computeMealPantryWarnings(plan, reconciled, feedback, nutritionDb);
}
