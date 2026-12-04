"use client";

import React, { useState, useEffect, useMemo } from "react";
import { X, Package, Search, Truck } from "lucide-react";
import { HouseholdInventoryData, InventoryStatus } from "@/types/meal-plan";

interface InventoryModalProps {
  inventory: HouseholdInventoryData;
  isOpen: boolean;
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

function formatDateIt(iso: string): string {
  const parts = iso.split("T")[0].split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function InventoryModal({
  inventory,
  isOpen,
  onClose,
}: InventoryModalProps) {
  const [selectedSection, setSelectedSection] = useState<string>("all");
  const [query, setQuery] = useState<string>("");

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    if (isOpen) {
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  const filteredSections = useMemo(() => {
    const q = query.trim().toLowerCase();
    return inventory.sections
      .filter((sec) => selectedSection === "all" || sec.id === selectedSection)
      .map((sec) => ({
        ...sec,
        items: sec.items.filter(
          (item) =>
            !q ||
            item.name.toLowerCase().includes(q) ||
            (item.notes && item.notes.toLowerCase().includes(q))
        ),
      }))
      .filter((sec) => sec.items.length > 0);
  }, [inventory.sections, selectedSection, query]);

  if (!isOpen) return null;

  const totalItems = inventory.sections.reduce(
    (sum, sec) => sum + sec.items.length,
    0
  );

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
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[#4A6B53]">
                      Inventario Casa
                    </span>
                    <span className="text-xs text-stone-300">•</span>
                    <span className="text-xs text-stone-500">
                      Aggiornato {formatDateIt(inventory.last_updated)}
                    </span>
                  </div>
                  <h2 className="mt-1 font-serif text-2xl font-semibold text-[#1A1A1A]">
                    Frigo, Freezer e Dispensa
                  </h2>
                  <p className="mt-1 text-xs text-stone-500">
                    {totalItems} voci tracciate • Fonte: {inventory.last_source}
                  </p>
                </div>
                <button
                  onClick={onClose}
                  className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Search */}
              <div className="relative mt-4">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-stone-400" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Cerca ingrediente o nota in casa..."
                  className="w-full rounded-md border border-[#E7E5E4] bg-[#FAF9F6] py-2 pr-3 pl-9 text-xs text-stone-800 placeholder:text-stone-400 focus:border-[#4A6B53] focus:bg-white focus:outline-none"
                />
              </div>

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
                  Tutti ({totalItems})
                </button>
                {inventory.sections.map((sec) => (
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
                    Nessuna voce trovata in questa sezione.
                  </p>
                </div>
              ) : (
                filteredSections.map((sec) => (
                  <div key={sec.id}>
                    <h3 className="border-b border-stone-200 pb-1.5 font-serif text-sm font-semibold text-[#1A1A1A]">
                      {sec.label} ({sec.items.length})
                    </h3>
                    <ul className="mt-2 divide-y divide-stone-100 rounded-lg border border-[#E7E5E4] bg-[#FAF9F6]">
                      {sec.items.map((item, idx) => {
                        const badge =
                          STATUS_BADGE[item.status] || STATUS_BADGE.disponibile;
                        return (
                          <li
                            key={idx}
                            className="flex flex-col gap-1.5 px-3.5 py-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-3"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="break-words text-xs font-medium text-stone-800">
                                {item.name}
                              </div>
                              {item.notes && (
                                <div className="mt-0.5 break-words text-[11px] text-stone-500">
                                  {item.notes}
                                </div>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 sm:max-w-[50%] sm:shrink-0 sm:justify-end">
                              <span className="break-words text-[11px] font-medium text-stone-500 sm:text-right">
                                {item.qty}
                              </span>
                              <span
                                className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}
                              >
                                {badge.label}
                              </span>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))
              )}
            </div>

            {/* Footer */}
            <div className="border-t border-[#E7E5E4] bg-[#FAF9F6] px-6 py-4">
              <button
                onClick={onClose}
                className="w-full rounded-md bg-[#1A1A1A] py-2 text-xs font-semibold text-white transition-colors hover:bg-stone-800"
              >
                Chiudi Dispensa
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
