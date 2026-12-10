"use client";

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  WeeklyPlanData,
  HouseholdInventoryData,
  Meal,
  DayPlan,
  MealFeedbackData,
  InventoryStatus,
  ReplanRequestData,
} from "@/types/meal-plan";
import {
  applyFeedbackAction,
  FeedbackAction,
  getMealNoteKey,
} from "@/lib/combination-normalizer";
import {
  applyInventoryAction,
  InventoryActionPayload,
} from "@/lib/pantry-reconciler";
import {
  computeMealPantryWarningsWithDb,
  reconcilePantryWithDb,
} from "@/lib/pantry-client";
import { Header } from "./Header";
import { MacroBar } from "./MacroBar";
import { DayTabs } from "./DayTabs";
import { DayView } from "./DayView";
import { RecipeDrawer } from "./RecipeDrawer";
import { CartModal } from "./CartModal";
import { InventoryModal } from "./InventoryModal";
import { ReplanModal } from "./ReplanModal";
import { PinPromptModal } from "./PinPromptModal";
import { X, CheckCircle2, ShieldCheck, Heart } from "lucide-react";

interface DashboardShellProps {
  initialData: WeeklyPlanData;
  inventoryData: HouseholdInventoryData;
  initialFeedback: MealFeedbackData;
}

const FEEDBACK_STORAGE_KEY = "meal-planner-feedback-v1";
const INVENTORY_STORAGE_KEY = "meal-planner-inventory-v1";
const PIN_STORAGE_KEY = "meal-planner-pin-v1";

const IDLE_REPLAN: ReplanRequestData = {
  id: "",
  status: "idle",
  requested_at: "",
  from_date: "",
  only_pantry: true,
};

type PendingProtectedAction =
  | { kind: "inventory"; payload: InventoryActionPayload }
  | { kind: "replan"; userNote: string };

function getTodayIsoDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function resolveTodayDayId(days: DayPlan[]): string {
  if (!days || days.length === 0) return "sabato-2026-10-31";
  const todayStr = getTodayIsoDate();

  const match = days.find((d) => d.date === todayStr);
  if (match) return match.id;
  if (todayStr < days[0].date) return days[0].id;
  if (todayStr > days[days.length - 1].date) return days[days.length - 1].id;
  return days[0].id;
}

function getInventoryLatestTimestamp(inv: HouseholdInventoryData): string {
  let latest = inv.last_updated || "";
  for (const sec of inv.sections || []) {
    for (const item of sec.items || []) {
      if (item.depleted_at && item.depleted_at > latest) {
        latest = item.depleted_at;
      }
      if (item.manual_override?.updated_at && item.manual_override.updated_at > latest) {
        latest = item.manual_override.updated_at;
      }
    }
  }
  return latest;
}

export function DashboardShell({
  initialData,
  inventoryData,
  initialFeedback,
}: DashboardShellProps) {
  const [planData, setPlanData] = useState<WeeklyPlanData>(initialData);
  const [inventory, setInventory] = useState<HouseholdInventoryData>(inventoryData);
  const [feedback, setFeedback] = useState<MealFeedbackData>(initialFeedback);
  const [replanState, setReplanState] = useState<ReplanRequestData>(IDLE_REPLAN);

  const [selectedDayId, setSelectedDayId] = useState<string>(() => {
    if (typeof window !== "undefined") {
      return resolveTodayDayId(initialData.days);
    }
    return initialData.days[0]?.id || "sabato-2026-10-31";
  });

  const [activeRecipeMeal, setActiveRecipeMeal] = useState<Meal | null>(null);
  const [isCartOpen, setIsCartOpen] = useState<boolean>(false);
  const [isInventoryOpen, setIsInventoryOpen] = useState<boolean>(false);
  const [isReplanOpen, setIsReplanOpen] = useState<boolean>(false);
  const [isDietInfoOpen, setIsDietInfoOpen] = useState<boolean>(false);

  const [isInventorySaving, setIsInventorySaving] = useState<boolean>(false);
  const [inventoryError, setInventoryError] = useState<string | null>(null);
  const [isReplanSubmitting, setIsReplanSubmitting] = useState<boolean>(false);
  const [replanError, setReplanError] = useState<string | null>(null);

  const [storedPin, setStoredPin] = useState<string>("");
  const [isPinModalOpen, setIsPinModalOpen] = useState<boolean>(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const pendingActionRef = useRef<PendingProtectedAction | null>(null);

  // Hydrate cached PIN, feedback, and inventory, then sync live state from APIs
  useEffect(() => {
    try {
      const savedPin = localStorage.getItem(PIN_STORAGE_KEY) || "";
      if (savedPin) setStoredPin(savedPin);
    } catch {
      // ignore
    }

    let localFeedbackUpdated = "";
    try {
      const cachedFb = localStorage.getItem(FEEDBACK_STORAGE_KEY);
      if (cachedFb) {
        const parsed = JSON.parse(cachedFb) as MealFeedbackData;
        if (parsed && parsed.eaten_meals && parsed.disliked_combinations) {
          localFeedbackUpdated = parsed.last_updated || "";
          setFeedback(parsed);
        }
      }
    } catch {
      // ignore
    }

    let localInvLatest = "";
    try {
      const cachedInv = localStorage.getItem(INVENTORY_STORAGE_KEY);
      if (cachedInv) {
        const parsed = JSON.parse(cachedInv) as HouseholdInventoryData;
        if (parsed && Array.isArray(parsed.sections)) {
          localInvLatest = getInventoryLatestTimestamp(parsed);
          setInventory(parsed);
        }
      }
    } catch {
      // ignore
    }

    fetch("/api/meal-feedback", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (payload?.ok && payload?.data) {
          const remote = payload.data as MealFeedbackData;
          const remoteUpdated = remote.last_updated || "";
          if (!localFeedbackUpdated || remoteUpdated >= localFeedbackUpdated) {
            setFeedback(remote);
            try {
              localStorage.setItem(FEEDBACK_STORAGE_KEY, JSON.stringify(remote));
            } catch {
              // ignore
            }
          }
        }
      })
      .catch(() => {});

    fetch("/api/inventory", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (payload?.ok && payload?.data) {
          const remote = payload.data as HouseholdInventoryData;
          const remoteLatest = getInventoryLatestTimestamp(remote);
          if (!localInvLatest || remoteLatest >= localInvLatest) {
            setInventory(remote);
            try {
              localStorage.setItem(INVENTORY_STORAGE_KEY, JSON.stringify(remote));
            } catch {
              // ignore
            }
          }
        }
      })
      .catch(() => {});

    fetch("/api/plan", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (payload?.ok && payload?.data?.days) {
          setPlanData(payload.data as WeeklyPlanData);
        }
      })
      .catch(() => {});

    fetch("/api/replan-request", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (payload?.ok && payload?.data) {
          setReplanState(payload.data as ReplanRequestData);
        }
      })
      .catch(() => {});
  }, []);

  // Live polling while Antigravity replan is pending or running
  const prevReplanStatusRef = useRef<ReplanRequestData["status"]>("idle");
  useEffect(() => {
    const prevStatus = prevReplanStatusRef.current;
    prevReplanStatusRef.current = replanState.status;

    if (
      (prevStatus === "pending" || prevStatus === "running") &&
      replanState.status === "completed"
    ) {
      fetch("/api/plan", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((payload) => {
          if (payload?.ok && payload?.data?.days) {
            setPlanData(payload.data as WeeklyPlanData);
          }
        })
        .catch(() => {});

      fetch("/api/inventory", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((payload) => {
          if (payload?.ok && payload?.data) {
            setInventory(payload.data as HouseholdInventoryData);
            try {
              localStorage.setItem(INVENTORY_STORAGE_KEY, JSON.stringify(payload.data));
            } catch {
              // ignore
            }
          }
        })
        .catch(() => {});
    }
  }, [replanState.status]);

  useEffect(() => {
    if (replanState.status !== "pending" && replanState.status !== "running") {
      return;
    }
    const timer = window.setInterval(() => {
      fetch("/api/replan-request", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((payload) => {
          if (payload?.ok && payload?.data) {
            setReplanState(payload.data as ReplanRequestData);
          }
        })
        .catch(() => {});
    }, 5000);

    return () => window.clearInterval(timer);
  }, [replanState.status]);

  const executeInventoryAction = useCallback(
    async (payload: InventoryActionPayload, pinOverride?: string) => {
      const pinToUse = (pinOverride ?? storedPin).trim();
      if (!pinToUse) {
        pendingActionRef.current = { kind: "inventory", payload };
        setPinError(null);
        setIsPinModalOpen(true);
        return;
      }

      const previousInventory = inventory;
      setInventoryError(null);
      setIsInventorySaving(true);

      let optimistic: HouseholdInventoryData;
      try {
        optimistic = applyInventoryAction(inventory, payload, new Date());
        setInventory(optimistic);
        try {
          localStorage.setItem(INVENTORY_STORAGE_KEY, JSON.stringify(optimistic));
        } catch {
          // ignore
        }
      } catch (err) {
        setIsInventorySaving(false);
        setInventoryError(err instanceof Error ? err.message : "Azione non valida");
        return;
      }

      try {
        const res = await fetch("/api/inventory", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-dashboard-pin": pinToUse,
          },
          body: JSON.stringify({
            payload,
            clientState: previousInventory,
          }),
        });
        const json = await res.json().catch(() => null);

        if (res.status === 401) {
          setInventory(previousInventory);
          try {
            localStorage.setItem(INVENTORY_STORAGE_KEY, JSON.stringify(previousInventory));
            localStorage.removeItem(PIN_STORAGE_KEY);
          } catch {
            // ignore
          }
          setStoredPin("");
          pendingActionRef.current = { kind: "inventory", payload };
          setPinError(json?.error || "PIN non valido");
          setIsPinModalOpen(true);
          return;
        }

        if (!res.ok || !json?.ok) {
          setInventory(previousInventory);
          try {
            localStorage.setItem(INVENTORY_STORAGE_KEY, JSON.stringify(previousInventory));
          } catch {
            // ignore
          }
          setInventoryError(json?.error || "Errore durante il salvataggio in dispensa");
          return;
        }

        if (json.data) {
          setInventory(json.data as HouseholdInventoryData);
          try {
            localStorage.setItem(INVENTORY_STORAGE_KEY, JSON.stringify(json.data));
          } catch {
            // ignore
          }
        }
      } catch {
        setInventoryError("Connessione assente: modifica salvata solo localmente");
      } finally {
        setIsInventorySaving(false);
      }
    },
    [inventory, storedPin]
  );

  const executeReplanAction = useCallback(
    async (userNote: string, pinOverride?: string) => {
      const pinToUse = (pinOverride ?? storedPin).trim();
      if (!pinToUse) {
        pendingActionRef.current = { kind: "replan", userNote };
        setPinError(null);
        setIsPinModalOpen(true);
        return;
      }

      setReplanError(null);
      setIsReplanSubmitting(true);

      try {
        const res = await fetch("/api/replan-request", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-dashboard-pin": pinToUse,
          },
          body: JSON.stringify({ userNote }),
        });
        const json = await res.json().catch(() => null);

        if (res.status === 401) {
          try {
            localStorage.removeItem(PIN_STORAGE_KEY);
          } catch {
            // ignore
          }
          setStoredPin("");
          pendingActionRef.current = { kind: "replan", userNote };
          setPinError(json?.error || "PIN non valido");
          setIsPinModalOpen(true);
          return;
        }

        if (!res.ok || !json?.ok) {
          setReplanError(json?.error || "Impossibile inviare la richiesta");
          return;
        }

        if (json.data) {
          setReplanState(json.data as ReplanRequestData);
        }
      } catch {
        setReplanError("Errore di rete durante l'invio ad Antigravity");
      } finally {
        setIsReplanSubmitting(false);
      }
    },
    [storedPin]
  );

  const handlePinSubmit = (pin: string) => {
    setStoredPin(pin);
    setPinError(null);
    setIsPinModalOpen(false);
    try {
      localStorage.setItem(PIN_STORAGE_KEY, pin);
    } catch {
      // ignore
    }

    const pending = pendingActionRef.current;
    pendingActionRef.current = null;
    if (!pending) return;

    if (pending.kind === "inventory") {
      void executeInventoryAction(pending.payload, pin);
    } else if (pending.kind === "replan") {
      void executeReplanAction(pending.userNote, pin);
    }
  };

  const handleFeedbackToggle = async (
    action: FeedbackAction,
    meal: Meal,
    ingredientName?: string,
    noteText?: string
  ) => {
    const mealPayload = {
      id: meal.id,
      date: selectedDay?.date,
      meal_type: meal.meal_type,
      title: meal.title,
      category: meal.category,
      ingredients: meal.ingredients.map((i) => ({
        name: i.name,
        qty: i.qty,
        category: i.category,
      })),
    };

    const optimistic = applyFeedbackAction(
      feedback,
      action,
      mealPayload,
      new Date(),
      ingredientName,
      noteText
    );
    setFeedback(optimistic);
    try {
      localStorage.setItem(FEEDBACK_STORAGE_KEY, JSON.stringify(optimistic));
    } catch {
      // ignore
    }

    try {
      const res = await fetch("/api/meal-feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          meal: mealPayload,
          ingredientName,
          noteText,
          clientState: feedback,
        }),
      });
      if (res.ok) {
        const payload = await res.json();
        if (payload?.ok && payload?.data) {
          setFeedback(payload.data as MealFeedbackData);
          try {
            localStorage.setItem(
              FEEDBACK_STORAGE_KEY,
              JSON.stringify(payload.data)
            );
          } catch {
            // ignore
          }
        }
      }
    } catch {
      // keep optimistic localStorage state when offline
    }
  };

  const reconciledPantry = useMemo(
    () => reconcilePantryWithDb(inventory, planData, feedback),
    [inventory, planData, feedback]
  );

  const pantryWarnings = useMemo(
    () => computeMealPantryWarningsWithDb(planData, reconciledPantry, feedback),
    [planData, reconciledPantry, feedback]
  );

  // Automatically advance to today on mount and when app resumes from background
  useEffect(() => {
    const syncCurrentDay = () => {
      const todayId = resolveTodayDayId(planData.days);
      if (todayId) {
        setSelectedDayId(todayId);
      }
    };

    syncCurrentDay();

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        syncCurrentDay();
      }
    };

    window.addEventListener("focus", syncCurrentDay);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      window.removeEventListener("focus", syncCurrentDay);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [planData.days]);

  const selectedDay =
    planData.days.find((d) => d.id === selectedDayId) || planData.days[0];

  return (
    <div className="flex min-h-screen flex-col">
      {/* 1. Header with Inventory, Replan, Diet Guidelines & Shopping List */}
      <Header
        cartSummary={planData.cart_summary}
        weekStart={planData.week_start}
        weekEnd={planData.week_end}
        inventoryCount={reconciledPantry.activeCount}
        replanStatus={replanState.status}
        onOpenInventory={() => setIsInventoryOpen(true)}
        onOpenReplan={() => {
          setReplanError(null);
          setIsReplanOpen(true);
        }}
        onOpenCart={() => setIsCartOpen(true)}
        onOpenDietInfo={() => setIsDietInfoOpen(true)}
      />

      {/* 2. Macro Nutrition Bar comparing Day Actuals vs 2063 kcal Target */}
      <MacroBar
        target={planData.macro_target}
        actual={selectedDay.daily_macros}
        dayName={selectedDay.day_name}
      />

      {/* 3. 7-Day Navigation Tabs */}
      <DayTabs
        days={planData.days}
        selectedDayId={selectedDayId}
        onSelectDay={(dayId) => setSelectedDayId(dayId)}
      />

      {/* 4. Active Day Meal Timeline View (5 meals) */}
      <main className="flex-1">
        <DayView
          key={selectedDay.id}
          day={selectedDay}
          feedback={feedback}
          pantryWarnings={pantryWarnings}
          onOpenRecipe={(meal) => setActiveRecipeMeal(meal)}
          onToggleEaten={(meal) => handleFeedbackToggle("toggle_eaten", meal)}
          onToggleDislike={(meal) => handleFeedbackToggle("toggle_dislike", meal)}
          onToggleIngredient={(meal, ingredientName) =>
            handleFeedbackToggle("toggle_ingredient", meal, ingredientName)
          }
          onSaveNote={(meal, noteText) =>
            handleFeedbackToggle("set_note", meal, undefined, noteText)
          }
        />
      </main>

      {/* 5. Interactive Recipe Drawer */}
      <RecipeDrawer
        meal={activeRecipeMeal}
        consumedIngredients={
          activeRecipeMeal
            ? feedback.consumed_ingredients?.[activeRecipeMeal.id] || []
            : []
        }
        mealNote={
          activeRecipeMeal
            ? feedback.meal_notes?.[
                getMealNoteKey(activeRecipeMeal.id, selectedDay.date)
              ]?.text ||
              feedback.meal_notes?.[activeRecipeMeal.id]?.text ||
              ""
            : ""
        }
        pantryWarning={
          activeRecipeMeal ? pantryWarnings[activeRecipeMeal.id] : undefined
        }
        onToggleIngredient={(meal, ingredientName) =>
          handleFeedbackToggle("toggle_ingredient", meal, ingredientName)
        }
        onClose={() => setActiveRecipeMeal(null)}
      />

      {/* 6. Esselunga Weekly Cart Review Modal */}
      <CartModal
        cartSummary={planData.cart_summary}
        weekStart={planData.week_start}
        weekEnd={planData.week_end}
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
      />

      {/* 7. Interactive Household Inventory Drawer */}
      <InventoryModal
        inventory={inventory}
        reconciled={reconciledPantry}
        isOpen={isInventoryOpen}
        isSaving={isInventorySaving}
        saveError={inventoryError}
        onMarkDepleted={(sectionId, itemKey, itemName) =>
          void executeInventoryAction({
            action: "mark_depleted",
            sectionId,
            itemKey,
            itemName,
          })
        }
        onRestoreItem={(sectionId, itemKey, itemName) =>
          void executeInventoryAction({
            action: "restore_item",
            sectionId,
            itemKey,
            itemName,
          })
        }
        onUpdateItem={(sectionId, itemKey, itemName, qtyText, status: InventoryStatus, notes) =>
          void executeInventoryAction({
            action: "update_item",
            sectionId,
            itemKey,
            itemName,
            qtyText,
            status,
            notes,
          })
        }
        onAddItem={(sectionId, name, qtyText, status: InventoryStatus, notes) =>
          void executeInventoryAction({
            action: "add_item",
            sectionId,
            name,
            qtyText,
            status,
            notes,
          })
        }
        onForceDeductMeal={(sectionId, itemKey, mealId) =>
          void executeInventoryAction({
            action: "force_deduct_meal",
            sectionId,
            itemKey,
            mealId,
          })
        }
        onResetOverride={(sectionId, itemKey, itemName) =>
          void executeInventoryAction({
            action: "reset_override",
            sectionId,
            itemKey,
            itemName,
          })
        }
        onOpenReplan={() => {
          setReplanError(null);
          setIsReplanOpen(true);
        }}
        onClose={() => setIsInventoryOpen(false)}
      />

      {/* 8. Local Antigravity Replan Modal */}
      <ReplanModal
        isOpen={isReplanOpen}
        replanState={replanState}
        isSubmitting={isReplanSubmitting}
        errorMessage={replanError}
        onTriggerReplan={(note) => void executeReplanAction(note)}
        onClose={() => setIsReplanOpen(false)}
      />

      {/* 9. Server-Verified PIN Modal */}
      <PinPromptModal
        isOpen={isPinModalOpen}
        errorMessage={pinError}
        onSubmit={handlePinSubmit}
        onClose={() => {
          pendingActionRef.current = null;
          setIsPinModalOpen(false);
        }}
      />

      {/* 10. Nutritionist Clinical Guidelines Modal */}
      {isDietInfoOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-stone-900/50 backdrop-blur-xs"
            onClick={() => setIsDietInfoOpen(false)}
          />
          <div className="relative w-full max-w-2xl rounded-xl border border-[#E7E5E4] bg-white p-6 shadow-2xl sm:p-8">
            <div className="flex items-start justify-between border-b border-stone-200 pb-4">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-[#4A6B53]">
                  Linee Guida Nutrizionali
                </span>
                <h3 className="mt-1 font-serif text-2xl font-semibold text-[#1A1A1A]">
                  Schema Dott.ssa Caglioni
                </h3>
                <p className="text-xs text-stone-500">
                  Davide Braghiroli • Regime 2.063 kcal / 112g Proteine
                </p>
              </div>
              <button
                onClick={() => setIsDietInfoOpen(false)}
                className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-6 max-h-[60vh] space-y-5 overflow-y-auto pr-2 text-xs leading-relaxed text-stone-700">
              <div className="rounded-lg border border-[#4A6B53]/20 bg-[#4A6B53]/5 p-4">
                <div className="flex items-center gap-2 text-[#4A6B53]">
                  <Heart className="h-4 w-4 shrink-0" />
                  <span className="font-semibold text-xs">Regole Fondamentali</span>
                </div>
                <ul className="mt-2 space-y-1.5 text-stone-600">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 text-[#4A6B53] shrink-0" />
                    <span>Tutti i pesi indicati sono intesi <strong>a crudo e al netto degli scarti</strong>.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 text-[#4A6B53] shrink-0" />
                    <span>Bevi almeno <strong>2.0 litri di acqua al giorno</strong> per supportare il metabolismo.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 text-[#4A6B53] shrink-0" />
                    <span>Usa succo di <strong>limone fresco</strong> per favorire l&apos;assorbimento del ferro vegetale e animale.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 text-[#4A6B53] shrink-0" />
                    <span>Cottura pasta <strong>al dente</strong> e pane <strong>tostato</strong> per ridurre l&apos;impatto glicemico e prolungare la sazietà.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 text-[#4A6B53] shrink-0" />
                    <span>Condimento massimo: <strong>10g olio extravergine d&apos;oliva a crudo</strong> a pranzo e cena.</span>
                  </li>
                </ul>
              </div>

              <div>
                <h4 className="font-serif text-sm font-semibold text-[#1A1A1A]">
                  Frequenze Proteiche Settimanali (14 Pasti Principali)
                </h4>
                <div className="mt-2 grid grid-cols-2 gap-2 text-stone-600 sm:grid-cols-4">
                  <div className="rounded border border-stone-200 bg-[#FAF9F6] p-2 text-center">
                    <strong className="block text-stone-900">Carne Bianca</strong>
                    <span>2 volte (150g)</span>
                  </div>
                  <div className="rounded border border-stone-200 bg-[#FAF9F6] p-2 text-center">
                    <strong className="block text-stone-900">Carne Rossa</strong>
                    <span>1 volta (120g)</span>
                  </div>
                  <div className="rounded border border-stone-200 bg-[#FAF9F6] p-2 text-center">
                    <strong className="block text-stone-900">Affettati Magri</strong>
                    <span>1 volta (100g)</span>
                  </div>
                  <div className="rounded border border-stone-200 bg-[#FAF9F6] p-2 text-center">
                    <strong className="block text-stone-900">Pesce</strong>
                    <span>2 volte (200g/125g)</span>
                  </div>
                  <div className="rounded border border-stone-200 bg-[#FAF9F6] p-2 text-center">
                    <strong className="block text-stone-900">Uova</strong>
                    <span>2 volte (2 uova)</span>
                  </div>
                  <div className="rounded border border-stone-200 bg-[#FAF9F6] p-2 text-center">
                    <strong className="block text-stone-900">Legumi/Tofu</strong>
                    <span>3 volte (150g/125g)</span>
                  </div>
                  <div className="rounded border border-stone-200 bg-[#FAF9F6] p-2 text-center">
                    <strong className="block text-stone-900">Formaggi</strong>
                    <span>2 volte (100g/70g)</span>
                  </div>
                  <div className="rounded border border-stone-200 bg-[#FAF9F6] p-2 text-center">
                    <strong className="block text-stone-900">Pasto Libero</strong>
                    <span>1 volta (Pizza)</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 border-t border-stone-200 pt-3 text-[11px] text-stone-500">
                <ShieldCheck className="h-4 w-4 text-[#4A6B53] shrink-0" />
                <span>È consentito invertire liberamente il pranzo con la cena dello stesso giorno se gradito.</span>
              </div>
            </div>

            <div className="mt-6 border-t border-stone-200 pt-4">
              <button
                onClick={() => setIsDietInfoOpen(false)}
                className="w-full rounded-md bg-[#1A1A1A] py-2 text-xs font-semibold text-white transition-colors hover:bg-stone-800"
              >
                Ho Capito
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
