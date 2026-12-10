"use client";

import React, { useState, useEffect, useRef } from "react";
import Image from "next/image";
import {
  Utensils,
  Flame,
  ChevronRight,
  Sparkles,
  Check,
  ThumbsDown,
  StickyNote,
  AlertTriangle,
} from "lucide-react";
import { DislikedCombination, Meal } from "@/types/meal-plan";
import { MealPantryWarning } from "@/lib/pantry-reconciler";

interface MealCardProps {
  meal: Meal;
  isMainMeal?: boolean;
  isEaten?: boolean;
  consumedIngredients?: string[];
  isDisliked?: boolean;
  matchedDislikedCombo?: DislikedCombination;
  noteText?: string;
  pantryWarning?: MealPantryWarning;
  onOpenRecipe: (meal: Meal) => void;
  onToggleEaten?: (meal: Meal) => void;
  onToggleDislike?: (meal: Meal) => void;
  onToggleIngredient?: (meal: Meal, ingredientName: string) => void;
  onSaveNote?: (meal: Meal, noteText: string) => void;
}

export function MealCard({
  meal,
  isMainMeal = false,
  isEaten = false,
  consumedIngredients = [],
  isDisliked = false,
  matchedDislikedCombo,
  noteText = "",
  pantryWarning,
  onOpenRecipe,
  onToggleEaten,
  onToggleDislike,
  onToggleIngredient,
  onSaveNote,
}: MealCardProps) {
  const [imgSrc, setImgSrc] = useState<string>(meal.image_url || "/placeholder-dish.svg");
  const [isNoteOpen, setIsNoteOpen] = useState<boolean>(false);
  const [draftNote, setDraftNote] = useState<string>(noteText);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setImgSrc(meal.image_url || "/placeholder-dish.svg");
  }, [meal.image_url, meal.id]);

  useEffect(() => {
    if (!isNoteOpen) {
      setDraftNote(noteText);
    }
  }, [noteText, isNoteOpen]);

  useEffect(() => {
    if (isNoteOpen) {
      textareaRef.current?.focus();
    }
  }, [isNoteOpen]);

  const hasNote = Boolean(noteText.trim());

  const mealTypeLabels: Record<Meal["meal_type"], string> = {
    colazione: "Colazione",
    pranzo: "Pranzo",
    spuntino_pomeriggio: "Spuntino Pomeriggio",
    cena: "Cena",
    dopocena: "Spuntino Dopocena",
  };

  const isFreeMeal = meal.is_free_meal;

  return (
    <article
      onClick={() => onOpenRecipe(meal)}
      className={`group relative flex cursor-pointer flex-col justify-between overflow-hidden rounded-xl border border-[#E7E5E4] bg-white transition-all hover:border-stone-400 hover:shadow-sm ${
        isMainMeal ? "md:col-span-6 lg:col-span-6" : "md:col-span-4 lg:col-span-4"
      }`}
    >
      <div>
        {/* Main meal hero dish image */}
        {isMainMeal && (
          <div className="relative aspect-[16/9] w-full overflow-hidden bg-stone-100 border-b border-[#E7E5E4]">
            <Image
              src={imgSrc}
              alt={meal.title}
              fill
              className="object-cover transition-transform duration-300 group-hover:scale-[1.02]"
              onError={() => setImgSrc("/placeholder-dish.svg")}
              sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
            />
            {/* Category Pill on Image */}
            <div className="absolute left-3 top-3 flex items-center gap-1.5">
              <span className="rounded-md border border-[#E7E5E4]/80 bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-stone-800 shadow-sm backdrop-blur-xs">
                {mealTypeLabels[meal.meal_type]}
              </span>
              {isFreeMeal ? (
                <span className="flex items-center gap-1 rounded-md border border-[#C25E3F] bg-[#C25E3F] px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm">
                  <Sparkles className="h-3 w-3" />
                  Pasto Libero
                </span>
              ) : (
                <span className="rounded-md border border-[#4A6B53]/30 bg-[#4A6B53]/10 px-2 py-1 text-[11px] font-medium text-[#4A6B53] backdrop-blur-xs">
                  {meal.category}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Card Body */}
        <div className="p-4 sm:p-6">
          {!isMainMeal && (
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-stone-500">
                {mealTypeLabels[meal.meal_type]}
              </span>
              <span className="rounded-md bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-600">
                {meal.category}
              </span>
            </div>
          )}

          <h2 className="font-serif text-lg font-semibold tracking-tight text-[#1A1A1A] group-hover:text-stone-700">
            {meal.title}
          </h2>

          {meal.subtitle && (
            <p className="mt-1 text-xs text-stone-500 line-clamp-2 leading-relaxed">
              {meal.subtitle}
            </p>
          )}

          {!isEaten &&
            pantryWarning &&
            pantryWarning.missingCount + pantryWarning.depletedCount > 0 && (
              <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50/90 px-2 py-1 text-[11px] font-medium text-amber-900">
                <AlertTriangle className="h-3 w-3 shrink-0 text-amber-700" />
                <span>
                  {pantryWarning.missingCount + pantryWarning.depletedCount}{" "}
                  {pantryWarning.missingCount + pantryWarning.depletedCount === 1
                    ? "ingrediente mancante/finito"
                    : "ingredienti mancanti/finiti"}{" "}
                  in dispensa
                </span>
              </div>
            )}

          {/* Key Ingredients Summary */}
          <div className="mt-4 border-t border-stone-100 pt-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
              Ingredienti Chiave
            </span>
            <ul className="mt-1.5 space-y-1">
              {meal.ingredients.slice(0, 3).map((ing, idx) => {
                const isIngConsumed = isEaten || consumedIngredients.includes(ing.name);
                const ingIssue = !isIngConsumed
                  ? pantryWarning?.issuesByIngredient[ing.name]
                  : undefined;
                return (
                  <li key={idx} className="flex items-center justify-between gap-2 text-xs text-stone-600">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleIngredient?.(meal, ing.name);
                      }}
                      className="flex min-w-0 items-center gap-2 pr-1 text-left hover:text-stone-900"
                      title={isIngConsumed ? "Segnato come consumato" : "Segna ingrediente consumato"}
                    >
                      <span
                        className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border transition-colors ${
                          isIngConsumed
                            ? "border-[#4A6B53] bg-[#4A6B53] text-white"
                            : "border-stone-300 bg-white"
                        }`}
                      >
                        {isIngConsumed && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                      </span>
                      <span
                        className={`truncate ${
                          isIngConsumed ? "text-stone-400 line-through" : ""
                        }`}
                      >
                        {ing.name}
                      </span>
                      {ingIssue && (
                        <span
                          className={`shrink-0 rounded px-1 py-0.2 text-[9px] font-semibold ${
                            ingIssue.kind === "depleted"
                              ? "bg-rose-100 text-rose-800"
                              : ingIssue.kind === "missing"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-stone-200 text-stone-700"
                          }`}
                        >
                          {ingIssue.kind === "depleted"
                            ? "Finito"
                            : ingIssue.kind === "missing"
                            ? "Manca"
                            : "Poco"}
                        </span>
                      )}
                    </button>
                    <span className="font-medium text-stone-900 shrink-0">{ing.qty}</span>
                  </li>
                );
              })}
              {meal.ingredients.length > 3 && (
                <li className="text-[11px] italic text-stone-400">
                  + altri {meal.ingredients.length - 3} ingredienti
                </li>
              )}
            </ul>
          </div>
        </div>
      </div>

      {/* Card Footer: Macros & CTA */}
      <div className="border-t border-[#E7E5E4] bg-[#FAF9F6] p-4 sm:px-6 sm:py-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1 text-xs font-semibold text-[#1A1A1A]">
              <Flame className="h-3.5 w-3.5 text-[#C25E3F]" />
              <span>{meal.kcal} kcal</span>
            </div>
            <div className="hidden text-[11px] text-stone-500 sm:flex sm:gap-2">
              <span>P: <strong className="font-semibold text-stone-800">{meal.macros.proteins_g}g</strong></span>
              <span>C: <strong className="font-semibold text-stone-800">{meal.macros.carbs_g}g</strong></span>
              <span>G: <strong className="font-semibold text-stone-800">{meal.macros.fats_g}g</strong></span>
            </div>
          </div>

          <button
            type="button"
            className="flex items-center gap-1 text-xs font-semibold text-stone-800 transition-colors group-hover:text-[#4A6B53]"
          >
            {meal.recipe_steps && meal.recipe_steps.length > 0 ? (
              <>
                <Utensils className="h-3.5 w-3.5" />
                <span>Ricetta</span>
              </>
            ) : (
              <span>Dettagli</span>
            )}
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Persistent Feedback Toggles (Eaten / Disliked Combination / Note) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="border-t border-[#E7E5E4] bg-white px-4 py-2.5 sm:px-6"
      >
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            role="checkbox"
            aria-checked={isEaten}
            aria-label={isEaten ? "Segnato come mangiato" : "Segna come mangiato"}
            onClick={() => onToggleEaten?.(meal)}
            className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors sm:text-xs ${
              isEaten
                ? "border-[#4A6B53] bg-[#4A6B53]/10 text-[#4A6B53]"
                : "border-[#E7E5E4] bg-[#FAF9F6] text-stone-600 hover:border-stone-300 hover:text-stone-900"
            }`}
          >
            <span
              className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border ${
                isEaten
                  ? "border-[#4A6B53] bg-[#4A6B53] text-white"
                  : "border-stone-300 bg-white"
              }`}
            >
              {isEaten && <Check className="h-2.5 w-2.5 stroke-[3]" />}
            </span>
            <span>Mangiato</span>
          </button>

          <button
            type="button"
            role="checkbox"
            aria-checked={isDisliked}
            aria-label={isDisliked ? "Combinazione esclusa" : "Non mi piace"}
            onClick={() => onToggleDislike?.(meal)}
            className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors sm:text-xs ${
              isDisliked
                ? "border-[#C25E3F] bg-[#C25E3F]/10 text-[#C25E3F]"
                : "border-[#E7E5E4] bg-[#FAF9F6] text-stone-600 hover:border-stone-300 hover:text-stone-900"
            }`}
          >
            <ThumbsDown className="h-3.5 w-3.5 shrink-0" />
            <span>{isDisliked ? "Esclusa" : "Non mi piace"}</span>
          </button>

          <button
            type="button"
            aria-expanded={isNoteOpen}
            title={hasNote ? "Visualizza o modifica nota" : "Aggiungi nota"}
            onClick={() => setIsNoteOpen((prev) => !prev)}
            className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors sm:text-xs ${
              hasNote || isNoteOpen
                ? "border-amber-600/40 bg-amber-50 text-amber-800"
                : "border-[#E7E5E4] bg-[#FAF9F6] text-stone-600 hover:border-stone-300 hover:text-stone-900"
            }`}
          >
            <StickyNote className="h-3.5 w-3.5 shrink-0" />
            <span>Nota</span>
            {hasNote && (
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-600"
              />
            )}
          </button>
        </div>

        {isNoteOpen && (
          <div className="mt-2 rounded-lg border border-[#E7E5E4] bg-[#FAF9F6] p-2.5">
            <textarea
              ref={textareaRef}
              rows={2}
              maxLength={1000}
              value={draftNote}
              onChange={(e) => setDraftNote(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                  e.preventDefault();
                  onSaveNote?.(meal, draftNote);
                  setIsNoteOpen(false);
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setDraftNote(noteText);
                  setIsNoteOpen(false);
                }
              }}
              placeholder="Es. mangiato metà, ingrediente finito, variante fatta..."
              className="w-full resize-none rounded-md border border-[#E7E5E4] bg-white px-2.5 py-1.5 text-xs text-stone-800 placeholder:text-stone-400 focus:border-[#4A6B53] focus:outline-none"
            />
            <div className="mt-2 flex items-center justify-between gap-2">
              <div>
                {hasNote && (
                  <button
                    type="button"
                    onClick={() => {
                      onSaveNote?.(meal, "");
                      setDraftNote("");
                      setIsNoteOpen(false);
                    }}
                    className="rounded px-2 py-1 text-[11px] font-medium text-[#C25E3F] transition-colors hover:bg-[#C25E3F]/10"
                  >
                    Elimina
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setDraftNote(noteText);
                    setIsNoteOpen(false);
                  }}
                  className="rounded-md border border-[#E7E5E4] bg-white px-2.5 py-1 text-[11px] font-medium text-stone-600 transition-colors hover:bg-stone-100"
                >
                  Chiudi
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onSaveNote?.(meal, draftNote);
                    setIsNoteOpen(false);
                  }}
                  className="rounded-md bg-[#4A6B53] px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-[#3d5945]"
                >
                  Salva
                </button>
              </div>
            </div>
          </div>
        )}

        {matchedDislikedCombo && (
          <p className="mt-1.5 text-[11px] leading-snug text-[#C25E3F]">
            Esclusa: <strong>{matchedDislikedCombo.label}</strong> • riproponibile dal{" "}
            {matchedDislikedCombo.retest_after.split("-").reverse().join("/")} (cooldown{" "}
            {matchedDislikedCombo.cooldown_years}{" "}
            {matchedDislikedCombo.cooldown_years === 1 ? "anno" : "anni"})
          </p>
        )}
      </div>
    </article>
  );
}
