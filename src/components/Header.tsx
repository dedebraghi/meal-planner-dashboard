"use client";

import React from "react";
import { ShoppingCart, BookOpen, Calendar, Package, Sparkles } from "lucide-react";
import { CartSummary, ReplanStatus } from "@/types/meal-plan";

interface HeaderProps {
  cartSummary: CartSummary;
  weekStart?: string;
  weekEnd?: string;
  inventoryCount: number;
  replanStatus?: ReplanStatus;
  onOpenInventory: () => void;
  onOpenReplan: () => void;
  onOpenCart: () => void;
  onOpenDietInfo: () => void;
}

const ITALIAN_MONTHS = [
  "Gennaio",
  "Febbraio",
  "Marzo",
  "Aprile",
  "Maggio",
  "Giugno",
  "Luglio",
  "Agosto",
  "Settembre",
  "Ottobre",
  "Novembre",
  "Dicembre",
];

function formatWeekRangeLabel(weekStart?: string, weekEnd?: string): string {
  if (!weekStart || !weekEnd) return "31 Ottobre – 06 Novembre 2026";
  const startParts = weekStart.split("-");
  const endParts = weekEnd.split("-");
  if (startParts.length !== 3 || endParts.length !== 3) {
    return `${weekStart} – ${weekEnd}`;
  }
  const [sy, sm, sd] = startParts;
  const [ey, em, ed] = endParts;
  const startMonth = ITALIAN_MONTHS[Number(sm) - 1] || sm;
  const endMonth = ITALIAN_MONTHS[Number(em) - 1] || em;
  if (sy === ey) {
    return `${sd} ${startMonth} – ${ed} ${endMonth} ${ey}`;
  }
  return `${sd} ${startMonth} ${sy} – ${ed} ${endMonth} ${ey}`;
}

export function Header({
  cartSummary,
  weekStart,
  weekEnd,
  inventoryCount,
  replanStatus = "idle",
  onOpenInventory,
  onOpenReplan,
  onOpenCart,
  onOpenDietInfo,
}: HeaderProps) {
  const weekRangeLabel = formatWeekRangeLabel(weekStart, weekEnd);
  const isReplanActive = replanStatus === "pending" || replanStatus === "running";

  return (
    <header className="sticky top-0 z-30 border-b border-[#E7E5E4] bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6 lg:px-8">
        {/* Brand & Editorial Title */}
        <div className="flex flex-col">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold tracking-wider text-[#4A6B53] uppercase">
              Protocollo Nutrizionale
            </span>
            <span className="text-xs text-stone-400">•</span>
            <span className="text-xs text-stone-500">Dott.ssa Caglioni</span>
          </div>
          <h1 className="font-serif text-2xl font-semibold tracking-tight text-[#1A1A1A] sm:text-3xl">
            Menu Settimanale
          </h1>
          <div className="mt-1 flex items-center gap-2 text-xs text-stone-500">
            <Calendar className="h-3.5 w-3.5 text-stone-400" />
            <span>{weekRangeLabel}</span>
            <span>•</span>
            <span className="font-medium text-stone-700">Target 2.063 kcal / 112g Proteine</span>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Household Inventory Button */}
          <button
            onClick={onOpenInventory}
            className="flex items-center gap-2 rounded-md border border-[#4A6B53]/40 bg-[#4A6B53]/5 px-3 py-2 text-xs font-semibold text-[#1A1A1A] transition-colors hover:border-[#4A6B53] hover:bg-white"
            title="Inventario attuale di frigo, freezer e dispensa"
          >
            <Package className="h-4 w-4 text-[#4A6B53]" />
            <div className="flex flex-col text-left">
              <span className="leading-tight">Dispensa</span>
              <span className="text-[11px] font-normal text-stone-500">
                {inventoryCount} voci
              </span>
            </div>
          </button>

          {/* Local Antigravity Replan Button */}
          <button
            onClick={onOpenReplan}
            className="relative flex items-center gap-1.5 rounded-md border border-[#E7E5E4] bg-white px-2.5 py-2 text-xs font-semibold text-stone-800 transition-colors hover:border-[#4A6B53] hover:bg-[#4A6B53]/5"
            title="Rigenera i pasti rimanenti usando solo la Dispensa attuale (Antigravity)"
          >
            <Sparkles className="h-4 w-4 text-[#4A6B53]" />
            <span className="hidden sm:inline">Rigenera</span>
            {isReplanActive && (
              <span
                aria-label="Rigenerazione in corso"
                className="h-2 w-2 rounded-full bg-amber-500 animate-pulse"
              />
            )}
          </button>

          {/* Nutritionist Guidelines Button */}
          <button
            onClick={onOpenDietInfo}
            className="hidden items-center gap-2 rounded-md border border-[#E7E5E4] bg-white px-3 py-2 text-xs font-medium text-stone-700 transition-colors hover:bg-stone-50 sm:flex"
            title="Linee guida e indicazioni della Dott.ssa Caglioni"
          >
            <BookOpen className="h-4 w-4 text-stone-500" />
            <span>Linee Guida</span>
          </button>

          {/* Shopping List Button */}
          <button
            onClick={onOpenCart}
            className="flex items-center gap-2.5 rounded-md border border-[#C25E3F]/40 bg-[#FAF9F6] px-3.5 py-2 text-xs font-semibold text-[#1A1A1A] transition-colors hover:border-[#C25E3F] hover:bg-white"
          >
            <ShoppingCart className="h-4 w-4 text-[#C25E3F]" />
            <div className="flex flex-col text-left">
              <span className="leading-tight">Lista della Spesa</span>
              <span className="text-[11px] font-normal text-stone-500">
                {cartSummary.items_count} art. • {cartSummary.total_estimated_eur.toFixed(2)} €
              </span>
            </div>
          </button>
        </div>
      </div>
    </header>
  );
}
