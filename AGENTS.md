# AGENTS.md — Meal Planner Dashboard

## Panoramica Progetto
Web dashboard Next.js (`https://meal-planner-dashboard-gold.vercel.app`) e orchestratore settimanale del venerdì (`\MealPlannerWeeklyOrchestrator`) per il piano alimentare di Davide Braghiroli (protocollo Dott.ssa Elena Caglioni) e lista della spesa interattiva.

- **Stack e File Principali**:
  - `src/app/`, `src/components/` (`DashboardShell.tsx`, `Header.tsx`, `CartModal.tsx`, `DayView.tsx`, `RecipeDrawer.tsx`) — Next.js App Router, Tailwind CSS, deploy Vercel via `Git-as-CMS`.
  - `src/data/current-week.json` — Piano pasti settimanale e lista della spesa raggruppata.
  - `scripts/weekly_orchestrator.py` & `scripts/run_weekly.bat` — Generazione piano settimanale, push GitHub/Vercel e alert Telegram.
  - `scripts/esselunga_cart_filler.py` — Legacy script Playwright **DISATTIVATO**.

## Regole Operative
- **Divieto Assoluto Automazione/Scraping Esselunga**: NON lanciare `esselunga_cart_filler.py` né interrogare `spesaonline.esselunga.it` / `www.esselunga.it` tramite Playwright o browser headless. Il firewall perimetrale Esselunga (`185.96.117.x`) mette in quarantena temporanea l'IP pubblico di casa TIM a ogni run automatico.
- **Modalità Ufficiale Orchestratore**: `scripts/run_weekly.bat` e `scripts/weekly_orchestrator.py` girano sempre con `--skip-cart` attivo di default: generano esclusivamente menù settimanale, ricette e lista della spesa interattiva sulla dashboard Vercel, lasciando l'inserimento nel carrello Esselunga all'utente.
- **Preferenze Alimentari di Davide (NO Merluzzo)**: A Davide non piace il merluzzo (né il nasello). Non inserirlo mai nei piani settimanali né nella lista della spesa; preferire orata, branzino, salmone fresco, trota salmonata o tonno.

## Stato Corrente & Passaggio di Consegne (Ultimo Aggiornamento: 28/11/2026)
- **Completato:** Disabilitato lo step Esselunga Playwright (`skip_cart=True` di default); aggiornati `Header.tsx`, `CartModal.tsx` e `DashboardShell.tsx` con Lista della Spesa interattiva (`localStorage`, Copia Lista, date dinamiche); rigenerato `src/data/current-week.json` su `2026-W48` (`28/11–04/12/2026`) con lista da 27 articoli per 2 persone e regola **NO merluzzo/nasello** (sostituito con orata/branzino in regole, prompt orchestratore, Supermemory e piano W48); tutti i 39 unit test e `npm run build` verdi; push su `origin/main` per deploy Vercel.
- **In Sospeso / Bug Noti:** Nessuno.
- **Prossimo Passo Immediato:** Al prossimo venerdì `04/12` alle 08:00 l'orchestratore genererà `2026-W49` in `--skip-cart` senza toccare Esselunga.
