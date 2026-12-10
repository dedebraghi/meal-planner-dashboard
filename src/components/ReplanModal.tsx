"use client";

import React, { useState, useEffect } from "react";
import {
  X,
  Sparkles,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Clock,
} from "lucide-react";
import { ReplanRequestData } from "@/types/meal-plan";

interface ReplanModalProps {
  isOpen: boolean;
  replanState: ReplanRequestData;
  isSubmitting: boolean;
  errorMessage?: string | null;
  onTriggerReplan: (userNote: string) => void;
  onClose: () => void;
}

function formatTimeIt(iso?: string): string {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("it-IT", {
      timeZone: "Europe/Rome",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function ReplanModal({
  isOpen,
  replanState,
  isSubmitting,
  errorMessage,
  onTriggerReplan,
  onClose,
}: ReplanModalProps) {
  const [userNote, setUserNote] = useState("");

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isBusy =
    isSubmitting ||
    replanState.status === "pending" ||
    replanState.status === "running";

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    onTriggerReplan(userNote.trim());
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-stone-900/50 backdrop-blur-xs"
        onClick={onClose}
      />

      <div className="relative w-full max-w-lg rounded-xl border border-[#E7E5E4] bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between border-b border-stone-200 pb-4">
          <div>
            <div className="flex items-center gap-2 text-[#4A6B53]">
              <Sparkles className="h-4 w-4" />
              <span className="text-xs font-semibold uppercase tracking-wider">
                Antigravity Locale (PC Casa)
              </span>
            </div>
            <h3 className="mt-1 font-serif text-xl font-semibold text-[#1A1A1A]">
              Rigenera pasti con la Dispensa
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <p className="text-xs leading-relaxed text-stone-600">
            Rigenera <strong>solo i pasti non ancora mangiati da oggi a venerdì</strong> usando esclusivamente ciò che hai adesso in Dispensa, senza aggiungere nulla alla lista della spesa. La richiesta viene presa in carico da Antigravity sul tuo PC con notifica su Telegram.
          </p>

          {/* Status Banner */}
          {replanState.status === "pending" && (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <p className="font-semibold">Richiesta in coda ({formatTimeIt(replanState.requested_at)})</p>
                <p className="mt-0.5 text-[11px] text-amber-800">
                  Il bridge sul tuo PC la raccoglierà entro ~25 secondi.
                </p>
              </div>
            </div>
          )}

          {replanState.status === "running" && (
            <div className="flex items-start gap-2.5 rounded-lg border border-[#4A6B53]/30 bg-[#4A6B53]/10 p-3 text-xs text-[#2f4836]">
              <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[#4A6B53]" />
              <div>
                <p className="font-semibold">Antigravity sta rigenerando il menù...</p>
                <p className="mt-0.5 text-[11px]">
                  Avviato alle {formatTimeIt(replanState.started_at || replanState.requested_at)}. La dashboard si aggiornerà automaticamente al termine.
                </p>
              </div>
            </div>
          )}

          {replanState.status === "completed" && replanState.completed_at && (
            <div className="flex items-start gap-2.5 rounded-lg border border-[#4A6B53]/30 bg-[#4A6B53]/5 p-3 text-xs text-stone-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#4A6B53]" />
              <div>
                <p className="font-semibold text-[#4A6B53]">
                  Ultima rigenerazione completata ({formatTimeIt(replanState.completed_at)})
                </p>
                {replanState.summary && (
                  <p className="mt-1 text-[11px] leading-relaxed text-stone-600">
                    {replanState.summary}
                  </p>
                )}
              </div>
            </div>
          )}

          {replanState.status === "failed" && (
            <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
              <div>
                <p className="font-semibold">Ultima rigenerazione non riuscita</p>
                <p className="mt-0.5 text-[11px] text-rose-800">
                  {replanState.error || "Verifica che Antigravity sia aperto sul PC."}
                </p>
              </div>
            </div>
          )}

          {errorMessage && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-stone-700">
                  Nota facoltativa per Antigravity
                </label>
                <span className="text-[11px] text-stone-400">
                  {userNote.length}/300
                </span>
              </div>
              <textarea
                rows={3}
                maxLength={300}
                disabled={isBusy}
                value={userNote}
                onChange={(e) => setUserNote(e.target.value)}
                placeholder="Es. stasera siamo fuori cena, privilegia il salmone in freezer, domani niente pasta a pranzo..."
                className="mt-1.5 w-full resize-none rounded-lg border border-[#E7E5E4] bg-[#FAF9F6] px-3 py-2 text-xs text-stone-800 placeholder:text-stone-400 focus:border-[#4A6B53] focus:bg-white focus:outline-none disabled:opacity-60"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-md border border-[#E7E5E4] bg-white px-4 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-50"
              >
                Chiudi
              </button>
              <button
                type="submit"
                disabled={isBusy}
                className="flex flex-1 items-center justify-center gap-2 rounded-md bg-[#4A6B53] py-2 text-xs font-semibold text-white transition-colors hover:bg-[#3d5945] disabled:opacity-50"
              >
                {isBusy ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>
                      {replanState.status === "running"
                        ? "Rigenerazione in corso..."
                        : "Invio in corso..."}
                    </span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Avvia rigenerazione su Antigravity</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
