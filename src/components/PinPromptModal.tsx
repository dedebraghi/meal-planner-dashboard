"use client";

import React, { useState, useEffect, useRef } from "react";
import { X, Lock, AlertCircle } from "lucide-react";

interface PinPromptModalProps {
  isOpen: boolean;
  errorMessage?: string | null;
  onSubmit: (pin: string) => void;
  onClose: () => void;
}

export function PinPromptModal({
  isOpen,
  errorMessage,
  onSubmit,
  onClose,
}: PinPromptModalProps) {
  const [pin, setPin] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setPin("");
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [isOpen]);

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

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pin.trim();
    if (!trimmed) return;
    onSubmit(trimmed);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-stone-900/50 backdrop-blur-xs"
        onClick={onClose}
      />
      <div className="relative w-full max-w-sm rounded-xl border border-[#E7E5E4] bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-2 text-[#4A6B53]">
            <Lock className="h-4 w-4 shrink-0" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              Accesso Protetto
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <h3 className="mt-2 font-serif text-xl font-semibold text-[#1A1A1A]">
          Inserisci il PIN personale
        </h3>
        <p className="mt-1 text-xs leading-relaxed text-stone-500">
          Serve una sola volta per questo dispositivo per modificare la Dispensa o avviare la rigenerazione su Antigravity.
        </p>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <input
            ref={inputRef}
            type="password"
            inputMode="numeric"
            autoComplete="current-password"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="PIN personale"
            className="w-full rounded-md border border-[#E7E5E4] bg-[#FAF9F6] px-3 py-2.5 text-sm tracking-widest text-stone-900 placeholder:tracking-normal placeholder:text-stone-400 focus:border-[#4A6B53] focus:bg-white focus:outline-none"
          />

          {errorMessage && (
            <div className="flex items-center gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-md border border-[#E7E5E4] bg-white py-2 text-xs font-semibold text-stone-600 hover:bg-stone-50"
            >
              Annulla
            </button>
            <button
              type="submit"
              disabled={!pin.trim()}
              className="flex-1 rounded-md bg-[#1A1A1A] py-2 text-xs font-semibold text-white transition-colors hover:bg-stone-800 disabled:opacity-40"
            >
              Conferma PIN
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
