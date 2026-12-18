"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  X,
  Package,
  Search,
  Truck,
  Plus,
  Pencil,
  Check,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  Lock,
  Sparkles,
  Trash2,
} from "lucide-react";
import { HouseholdInventoryData, InventoryQtyUnit, InventoryStatus } from "@/types/meal-plan";
import {
  formatQuantityLabel,
  parseQuantity,
  parseQuantityWithFallbackUnit,
  ReconciledInventoryItem,
  ReconciledPantryResult,
} from "@/lib/pantry-reconciler";

interface InventoryModalProps {
  inventory: HouseholdInventoryData;
  reconciled: ReconciledPantryResult;
  isOpen: boolean;
  isSaving?: boolean;
  saveError?: string | null;
  onMarkDepleted: (sectionId: string, itemKey: string, itemName: string) => void;
  onRestoreItem: (sectionId: string, itemKey: string, itemName: string) => void;
  onUpdateItem: (
    sectionId: string,
    itemKey: string,
    itemName: string,
    qtyText: string,
    status: InventoryStatus,
    notes?: string
  ) => void;
  onAddItem: (
    sectionId: string,
    name: string,
    qtyText: string,
    status: InventoryStatus,
    notes?: string
  ) => void;
  onForceDeductMeal: (sectionId: string, itemKey: string, mealId: string) => void;
  onResetOverride: (sectionId: string, itemKey: string, itemName: string) => void;
  onOpenReplan: () => void;
  onClose: () => void;
}

const STATUS_BADGE: Record<
  InventoryStatus,
  { label: string; className: string }
> = {
  da_smaltire: {
    label: "Da smaltire",
    className: "border-amber-200 bg-amber-50 text-amber-800",
  },
  in_esaurimento: {
    label: "In esaurimento",
    className: "border-rose-200 bg-rose-50 text-rose-800",
  },
  riservato: {
    label: "Riservato",
    className: "border-stone-300 bg-stone-200 text-stone-700",
  },
  disponibile: {
    label: "Disponibile",
    className: "border-[#4A6B53]/30 bg-[#4A6B53]/10 text-[#4A6B53]",
  },
};

const EDITABLE_STATUS_OPTIONS: Array<{ value: InventoryStatus; label: string }> = [
  { value: "da_smaltire", label: "Da smaltire" },
  { value: "disponibile", label: "Disponibile" },
  { value: "in_esaurimento", label: "In esaurimento" },
];

const ADD_SECTION_OPTIONS = [
  { id: "frigorifero", label: "Frigorifero" },
  { id: "freezer", label: "Freezer" },
  { id: "dispensa", label: "Dispensa" },
  { id: "casa_detersivi", label: "Casa e Detersivi" },
];

function formatDateIt(iso: string): string {
  const parts = iso.split("T")[0].split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function computeHalfQtyText(
  currentQtyText: string,
  fallbackUnit?: InventoryQtyUnit | null
): string {
  const parsed = parseQuantityWithFallbackUnit(currentQtyText, fallbackUnit);
  if (!parsed) {
    return currentQtyText.includes("50%") ? "~25%" : "~50%";
  }
  if (parsed.value <= 0) return "0 g";
  const half = parsed.unit === "pz" ? Math.max(0.5, Math.round((parsed.value / 2) * 10) / 10) : Math.max(1, Math.round(parsed.value / 2));
  return formatQuantityLabel(half, parsed.unit, true);
}

export function InventoryModal({
  inventory,
  reconciled,
  isOpen,
  isSaving = false,
  saveError,
  onMarkDepleted,
  onRestoreItem,
  onUpdateItem,
  onAddItem,
  onForceDeductMeal,
  onResetOverride,
  onOpenReplan,
  onClose,
}: InventoryModalProps) {
  const [selectedSection, setSelectedSection] = useState<string>("all");
  const [query, setQuery] = useState<string>("");

  // Add item form state
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addName, setAddName] = useState("");
  const [addSectionId, setAddSectionId] = useState("frigorifero");
  const [addQty, setAddQty] = useState("");
  const [addStatus, setAddStatus] = useState<InventoryStatus>("disponibile");
  const [addNotes, setAddNotes] = useState("");

  // Inline item editor state
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editQty, setEditQty] = useState("");
  const [editStatus, setEditStatus] = useState<InventoryStatus>("disponibile");

  // Collapsible depleted drawer
  const [showDepleted, setShowDepleted] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (editingKey) {
          setEditingKey(null);
        } else {
          onClose();
        }
      }
    };
    if (isOpen) {
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, editingKey, onClose]);

  const filteredSections = useMemo(() => {
    const q = query.trim().toLowerCase();
    return reconciled.sections
      .filter((sec) => selectedSection === "all" || sec.id === selectedSection)
      .map((sec) => ({
        ...sec,
        items: sec.items.filter(
          (rec) =>
            !q ||
            rec.item.name.toLowerCase().includes(q) ||
            (rec.item.notes && rec.item.notes.toLowerCase().includes(q))
        ),
      }))
      .filter((sec) => sec.items.length > 0);
  }, [reconciled.sections, selectedSection, query]);

  const filteredDepleted = useMemo(() => {
    const q = query.trim().toLowerCase();
    return reconciled.depletedItems.filter(
      (rec) =>
        (selectedSection === "all" || rec.sectionId === selectedSection) &&
        (!q || rec.item.name.toLowerCase().includes(q))
    );
  }, [reconciled.depletedItems, selectedSection, query]);

  if (!isOpen) return null;

  const startEditing = (rec: ReconciledInventoryItem) => {
    setEditingKey(rec.itemKey);
    setEditQty(rec.effectiveQtyLabel);
    setEditStatus(rec.effectiveStatus === "riservato" ? "disponibile" : rec.effectiveStatus);
  };

  const handleSaveEdit = (rec: ReconciledInventoryItem) => {
    const trimmed = editQty.trim();
    if (!trimmed) return;
    onUpdateItem(rec.sectionId, rec.itemKey, rec.item.name, trimmed, editStatus);
    setEditingKey(null);
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!addName.trim()) return;
    onAddItem(
      addSectionId,
      addName.trim(),
      addQty.trim() || "1 pz",
      addStatus,
      addNotes.trim() || undefined
    );
    setAddName("");
    setAddQty("");
    setAddNotes("");
    setAddStatus("disponibile");
    setIsAddOpen(false);
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-stone-900/40 backdrop-blur-xs transition-opacity"
        onClick={onClose}
      />

      <div className="fixed inset-y-0 right-0 flex w-full max-w-full justify-end pl-4 sm:pl-10">
        <div className="w-full max-w-2xl bg-white shadow-xl">
          <div className="flex h-full flex-col overflow-y-auto">
            {/* Header */}
            <div className="border-b border-[#E7E5E4] px-6 py-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[#4A6B53]">
                      Dispensa Interattiva
                    </span>
                    <span className="text-xs text-stone-300">•</span>
                    <span className="text-xs text-stone-500">
                      Aggiornato {formatDateIt(inventory.last_updated)}
                    </span>
                    {isSaving && (
                      <span className="rounded-full bg-[#4A6B53]/10 px-2 py-0.5 text-[10px] font-semibold text-[#4A6B53]">
                        Salvataggio...
                      </span>
                    )}
                  </div>
                  <h2 className="mt-1 font-serif text-2xl font-semibold text-[#1A1A1A]">
                    Frigo, Freezer e Dispensa
                  </h2>
                  <p className="mt-1 text-xs text-stone-500">
                    {reconciled.activeCount} disponibili
                    {reconciled.depletedItems.length > 0
                      ? ` • ${reconciled.depletedItems.length} finiti`
                      : ""}
                    {" • "}
                    {inventory.last_source}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {saveError && (
                <div className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {saveError}
                </div>
              )}

              {/* Search + Add Item button */}
              <div className="mt-4 flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Cerca ingrediente o nota in casa..."
                    className="w-full rounded-md border border-[#E7E5E4] bg-[#FAF9F6] py-2 pr-3 pl-9 text-xs text-stone-800 placeholder:text-stone-400 focus:border-[#4A6B53] focus:bg-white focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setIsAddOpen((prev) => !prev)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-semibold transition-colors ${
                    isAddOpen
                      ? "border-[#1A1A1A] bg-[#1A1A1A] text-white"
                      : "border-[#4A6B53]/40 bg-[#4A6B53]/10 text-[#4A6B53] hover:bg-[#4A6B53]/20"
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Aggiungi</span>
                </button>
              </div>

              {/* Inline Add Product Form */}
              {isAddOpen && (
                <form
                  onSubmit={handleAddSubmit}
                  className="mt-3 space-y-2.5 rounded-lg border border-[#4A6B53]/30 bg-[#FAF9F6] p-3.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#1A1A1A]">
                      Nuovo prodotto in casa
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsAddOpen(false)}
                      className="text-[11px] text-stone-500 hover:text-stone-800"
                    >
                      Chiudi
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      required
                      value={addName}
                      onChange={(e) => setAddName(e.target.value)}
                      placeholder="Nome prodotto (es. Mozzarella, Zucchine...)"
                      className="rounded-md border border-[#E7E5E4] bg-white px-2.5 py-1.5 text-xs text-stone-800 placeholder:text-stone-400 focus:border-[#4A6B53] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={addQty}
                      onChange={(e) => setAddQty(e.target.value)}
                      placeholder="Quantità (es. 500 g, 2 pz, 1 L)"
                      className="rounded-md border border-[#E7E5E4] bg-white px-2.5 py-1.5 text-xs text-stone-800 placeholder:text-stone-400 focus:border-[#4A6B53] focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <select
                      value={addSectionId}
                      onChange={(e) => setAddSectionId(e.target.value)}
                      className="rounded-md border border-[#E7E5E4] bg-white px-2.5 py-1.5 text-xs text-stone-800 focus:border-[#4A6B53] focus:outline-none"
                    >
                      {ADD_SECTION_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={addStatus}
                      onChange={(e) => setAddStatus(e.target.value as InventoryStatus)}
                      className="rounded-md border border-[#E7E5E4] bg-white px-2.5 py-1.5 text-xs text-stone-800 focus:border-[#4A6B53] focus:outline-none"
                    >
                      {EDITABLE_STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <input
                    type="text"
                    value={addNotes}
                    onChange={(e) => setAddNotes(e.target.value)}
                    placeholder="Nota opzionale (es. scadenza, aperto...)"
                    className="w-full rounded-md border border-[#E7E5E4] bg-white px-2.5 py-1.5 text-xs text-stone-800 placeholder:text-stone-400 focus:border-[#4A6B53] focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setIsAddOpen(false)}
                      className="rounded-md border border-[#E7E5E4] bg-white px-3 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-100"
                    >
                      Annulla
                    </button>
                    <button
                      type="submit"
                      disabled={!addName.trim()}
                      className="rounded-md bg-[#4A6B53] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3d5945] disabled:opacity-40"
                    >
                      Salva in Dispensa
                    </button>
                  </div>
                </form>
              )}

              {/* Zone filter tabs */}
              <div className="mt-3 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedSection("all")}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
                    selectedSection === "all"
                      ? "bg-[#1A1A1A] text-white"
                      : "border border-[#E7E5E4] bg-white text-stone-600 hover:bg-stone-50"
                  }`}
                >
                  Tutti ({reconciled.activeCount})
                </button>
                {reconciled.sections.map((sec) => (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => setSelectedSection(sec.id)}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
                      selectedSection === sec.id
                        ? "bg-[#1A1A1A] text-white"
                        : "border border-[#E7E5E4] bg-white text-stone-600 hover:bg-stone-50"
                    }`}
                  >
                    {sec.label} ({sec.items.length})
                  </button>
                ))}
              </div>
            </div>

            {/* Pending Deliveries Banner */}
            {inventory.pending_deliveries &&
              inventory.pending_deliveries.length > 0 && (
                <div className="border-b border-[#E7E5E4] bg-amber-50/70 px-6 py-3">
                  <div className="flex items-start gap-2 text-amber-900">
                    <Truck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <div className="text-[11px] leading-relaxed">
                      <strong>Scontrini in arrivo:</strong>{" "}
                      {inventory.pending_deliveries
                        .map(
                          (d) =>
                            `${d.store || "Esselunga"} (${d.items.length} art. dal ${formatDateIt(d.expected_date)})`
                        )
                        .join(" • ")}
                    </div>
                  </div>
                </div>
              )}

            {/* Body */}
            <div className="flex-1 space-y-6 px-6 py-6">
              {filteredSections.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-stone-300 bg-[#FAF9F6] py-10 text-center">
                  <Package className="h-6 w-6 text-stone-400" />
                  <p className="mt-2 text-xs text-stone-500">
                    Nessuna voce disponibile trovata in questa sezione.
                  </p>
                </div>
              ) : (
                filteredSections.map((sec) => (
                  <div key={sec.id}>
                    <h3 className="flex items-center gap-1.5 border-b border-stone-200 pb-1.5 font-serif text-sm font-semibold text-[#1A1A1A]">
                      <span>
                        {sec.label} ({sec.items.length})
                      </span>
                      {sec.id === "riservati" && (
                        <Lock className="h-3.5 w-3.5 text-stone-400" />
                      )}
                    </h3>
                    <ul className="mt-2 divide-y divide-stone-100 rounded-lg border border-[#E7E5E4] bg-[#FAF9F6]">
                      {sec.items.map((rec) => {
                        const badge =
                          STATUS_BADGE[rec.effectiveStatus] || STATUS_BADGE.disponibile;
                        const isEditing = editingKey === rec.itemKey;

                        return (
                          <li key={rec.itemKey} className="px-3.5 py-2.5">
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                              <div className="min-w-0 flex-1">
                                <div className="break-words text-xs font-medium text-stone-800">
                                  {rec.item.name}
                                </div>
                                {rec.item.notes && (
                                  <div className="mt-0.5 break-words text-[11px] text-stone-500">
                                    {rec.item.notes}
                                  </div>
                                )}

                                {/* Reconciliation / Override meta hints */}
                                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-stone-500">
                                  {rec.deductedLabel && (
                                    <span className="rounded bg-stone-200/70 px-1.5 py-0.5 font-medium text-stone-700">
                                      Base: {rec.baseQtyLabel} • {rec.deductedLabel}
                                    </span>
                                  )}
                                  {!rec.deductedLabel && rec.usedInMealsCount > 0 && (
                                    <span className="rounded bg-stone-200/70 px-1.5 py-0.5 font-medium text-stone-700">
                                      Usato in {rec.usedInMealsCount}{" "}
                                      {rec.usedInMealsCount === 1 ? "pasto" : "pasti"}
                                    </span>
                                  )}
                                  {rec.isManualOverride && (
                                    <span className="inline-flex items-center gap-1 rounded bg-[#4A6B53]/10 px-1.5 py-0.5 font-medium text-[#4A6B53]">
                                      <span>Aggiornato a mano</span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onResetOverride(
                                            rec.sectionId,
                                            rec.itemKey,
                                            rec.item.name
                                          )
                                        }
                                        className="underline hover:text-[#2f4836]"
                                        title="Ripristina calcolo automatico dalla dispensa originale"
                                      >
                                        Auto
                                      </button>
                                    </span>
                                  )}
                                  {rec.absorbedMeals.map((am) => (
                                    <span
                                      key={am.mealId}
                                      className="inline-flex items-center gap-1 rounded bg-amber-100/80 px-1.5 py-0.5 text-amber-900"
                                    >
                                      <span>
                                        Pasto già incluso ({am.qty})
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onForceDeductMeal(
                                            rec.sectionId,
                                            rec.itemKey,
                                            am.mealId
                                          )
                                        }
                                        className="font-semibold underline hover:text-amber-950"
                                      >
                                        Scala comunque
                                      </button>
                                    </span>
                                  ))}
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 sm:max-w-[55%] sm:shrink-0 sm:justify-end">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="break-words text-[11px] font-semibold text-stone-700 sm:text-right">
                                    {rec.effectiveQtyLabel}
                                  </span>
                                  <span
                                    className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}
                                  >
                                    {badge.label}
                                  </span>
                                </div>

                                {rec.isEditable && (
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        isEditing
                                          ? setEditingKey(null)
                                          : startEditing(rec)
                                      }
                                      className="inline-flex items-center gap-1 rounded border border-[#E7E5E4] bg-white px-2 py-1 text-[11px] font-medium text-stone-600 transition-colors hover:border-stone-400 hover:text-stone-900"
                                      title="Modifica quantità o stato"
                                    >
                                      <Pencil className="h-3 w-3" />
                                      <span>Modifica</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onMarkDepleted(
                                          rec.sectionId,
                                          rec.itemKey,
                                          rec.item.name
                                        )
                                      }
                                      className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 transition-colors hover:bg-rose-100"
                                      title="Segna come finito in 1 tap"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                      <span>Finito</span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Inline Quick Editor */}
                            {isEditing && (
                              <div className="mt-2.5 space-y-2 rounded-md border border-[#E7E5E4] bg-white p-2.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={editQty}
                                    onChange={(e) => setEditQty(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") {
                                        e.preventDefault();
                                        handleSaveEdit(rec);
                                      }
                                    }}
                                    placeholder="Es. 220 g, 2 pz, ~50%"
                                    className="min-w-0 flex-1 rounded border border-[#E7E5E4] bg-[#FAF9F6] px-2.5 py-1 text-xs text-stone-900 focus:border-[#4A6B53] focus:bg-white focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditQty(
                                        computeHalfQtyText(
                                          editQty,
                                          rec.effectiveQtyUnit ??
                                            parseQuantity(rec.item.qty)?.unit ??
                                            null
                                        )
                                      )
                                    }
                                    className="shrink-0 rounded border border-[#E7E5E4] bg-[#FAF9F6] px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-100"
                                    title="Dimezza quantità attuale"
                                  >
                                    Metà
                                  </button>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap gap-1">
                                    {EDITABLE_STATUS_OPTIONS.map((opt) => (
                                      <button
                                        key={opt.value}
                                        type="button"
                                        onClick={() => setEditStatus(opt.value)}
                                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                                          editStatus === opt.value
                                            ? "border-[#1A1A1A] bg-[#1A1A1A] text-white"
                                            : "border-[#E7E5E4] bg-[#FAF9F6] text-stone-600 hover:bg-stone-100"
                                        }`}
                                      >
                                        {opt.label}
                                      </button>
                                    ))}
                                  </div>

                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setEditingKey(null)}
                                      className="rounded border border-[#E7E5E4] bg-white px-2.5 py-1 text-[11px] font-medium text-stone-600 hover:bg-stone-100"
                                    >
                                      Annulla
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSaveEdit(rec)}
                                      className="inline-flex items-center gap-1 rounded bg-[#4A6B53] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#3d5945]"
                                    >
                                      <Check className="h-3 w-3" />
                                      <span>Salva</span>
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))
              )}

              {/* Collapsible Finiti di recente section */}
              {filteredDepleted.length > 0 && (
                <div className="rounded-lg border border-stone-200 bg-stone-50/70">
                  <button
                    type="button"
                    onClick={() => setShowDepleted((prev) => !prev)}
                    className="flex w-full items-center justify-between px-4 py-3 text-left"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-serif text-sm font-semibold text-stone-700">
                        Finiti di recente ({filteredDepleted.length})
                      </span>
                      <span className="text-[11px] text-stone-500">
                        Ripristinabili in 1 tap
                      </span>
                    </div>
                    {showDepleted ? (
                      <ChevronUp className="h-4 w-4 text-stone-500" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-stone-500" />
                    )}
                  </button>

                  {showDepleted && (
                    <ul className="divide-y divide-stone-200/70 border-t border-stone-200 bg-white">
                      {filteredDepleted.map((rec) => (
                        <li
                          key={rec.itemKey}
                          className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0">
                            <div className="break-words text-xs font-medium text-stone-500 line-through">
                              {rec.item.name}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-stone-400">
                              <span>{rec.sectionLabel}</span>
                              <span>•</span>
                              <span>
                                {rec.depletedReason === "consumed"
                                  ? "Esaurito dai pasti"
                                  : "Segnato finito"}
                              </span>
                            </div>
                          </div>

                          {rec.isEditable && (
                            <button
                              type="button"
                              onClick={() =>
                                onRestoreItem(
                                  rec.sectionId,
                                  rec.itemKey,
                                  rec.item.name
                                )
                              }
                              className="inline-flex shrink-0 items-center justify-center gap-1 self-start rounded-md border border-[#4A6B53]/40 bg-[#4A6B53]/10 px-2.5 py-1 text-[11px] font-semibold text-[#4A6B53] hover:bg-[#4A6B53]/20 sm:self-auto"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>Ripristina</span>
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="border-t border-[#E7E5E4] bg-[#FAF9F6] px-6 py-4">
              <div className="flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenReplan();
                  }}
                  className="flex flex-1 items-center justify-center gap-2 rounded-md border border-[#4A6B53] bg-[#4A6B53]/10 py-2 text-xs font-semibold text-[#4A6B53] transition-colors hover:bg-[#4A6B53]/20"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Rigenera pasti con Antigravity</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 rounded-md bg-[#1A1A1A] py-2 text-xs font-semibold text-white transition-colors hover:bg-stone-800"
                >
                  Chiudi Dispensa
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
