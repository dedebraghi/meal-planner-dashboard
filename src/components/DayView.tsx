"use client";

import React from "react";
import { DayPlan, DislikedCombination, Meal, MealFeedbackData } from "@/types/meal-plan";
import {
  getConsumedIngredientsForMeal,
  getDislikedComboIdForMeal,
  getEatenMealRecord,
  getMealNoteText,
} from "@/lib/combination-normalizer";
import { MealPantryWarning } from "@/lib/pantry-reconciler";
import { MealCard } from "./MealCard";

interface DayViewProps {
  day: DayPlan;
  feedback: MealFeedbackData;
  pantryWarnings?: Record<string, MealPantryWarning>;
  onOpenRecipe: (meal: Meal) => void;
  onToggleEaten: (meal: Meal) => void;
  onToggleDislike: (meal: Meal) => void;
  onToggleIngredient: (meal: Meal, ingredientName: string) => void;
  onSaveNote: (meal: Meal, noteText: string) => void;
}

export function DayView({
  day,
  feedback,
  pantryWarnings = {},
  onOpenRecipe,
  onToggleEaten,
  onToggleDislike,
  onToggleIngredient,
  onSaveNote,
}: DayViewProps) {
  const { colazione, pranzo, spuntino_pomeriggio, cena, dopocena } = day.meals;

  const getMealFeedbackProps = (meal: Meal) => {
    const isEaten = Boolean(getEatenMealRecord(feedback, meal.id, day.date));
    const consumedIngredients = getConsumedIngredientsForMeal(feedback, meal.id, day.date);
    const dislikedComboId = getDislikedComboIdForMeal(feedback, meal.id, day.date);
    const isDisliked = Boolean(dislikedComboId);
    const matchedDislikedCombo: DislikedCombination | undefined = dislikedComboId
      ? feedback.disliked_combinations.find((c) => c.id === dislikedComboId)
      : undefined;
    const noteText = getMealNoteText(feedback, meal.id, day.date);

    return {
      isEaten,
      consumedIngredients,
      isDisliked,
      matchedDislikedCombo,
      noteText,
      pantryWarning: pantryWarnings[meal.id],
      onOpenRecipe,
      onToggleEaten,
      onToggleDislike,
      onToggleIngredient,
      onSaveNote,
    };
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Editorial Section: Pasti Principali (Pranzo e Cena) */}
      <section className="mb-10">
        <div className="mb-4 flex items-center justify-between border-b border-[#E7E5E4] pb-2">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-[#4A6B53]">
              Pasti Principali • Frequenze Nutrizionali
            </span>
            <h2 className="font-serif text-xl font-semibold text-[#1A1A1A]">
              Pranzo & Cena
            </h2>
          </div>
          <span className="text-xs text-stone-500">
            Min. 200g verdura • 10g Olio EVO a crudo
          </span>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
          <MealCard key={pranzo.id} meal={pranzo} isMainMeal={true} {...getMealFeedbackProps(pranzo)} />
          <MealCard key={cena.id} meal={cena} isMainMeal={true} {...getMealFeedbackProps(cena)} />
        </div>
      </section>

      {/* Editorial Section: Colazione e Spuntini */}
      <section>
        <div className="mb-4 flex items-center justify-between border-b border-[#E7E5E4] pb-2">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-stone-500">
              Energia Costante • Rilascio Graduale
            </span>
            <h2 className="font-serif text-xl font-semibold text-[#1A1A1A]">
              Colazione e Spuntini
            </h2>
          </div>
          <span className="text-xs text-stone-500">
            Frutta fresca 150g • Yogurt greco 0% 150g • Frutta secca 20g
          </span>
        </div>

        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-12">
          <MealCard key={colazione.id} meal={colazione} isMainMeal={false} {...getMealFeedbackProps(colazione)} />
          <MealCard key={spuntino_pomeriggio.id} meal={spuntino_pomeriggio} isMainMeal={false} {...getMealFeedbackProps(spuntino_pomeriggio)} />
          <MealCard key={dopocena.id} meal={dopocena} isMainMeal={false} {...getMealFeedbackProps(dopocena)} />
        </div>
      </section>
    </div>
  );
}
