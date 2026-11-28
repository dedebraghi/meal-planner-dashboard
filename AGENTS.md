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

## Stato Corrente & Passaggio di Consegne (Ultimo Aggiornamento: 28/11/2026)
- **Completato:** Disabilitato lo step Esselunga Playwright in `run_weekly.bat` e `weekly_orchestrator.py` (`skip_cart=True` di default); aggiornati `Header.tsx`, `CartModal.tsx` e `DashboardShell.tsx` con date dinamiche, titolo "Lista della Spesa", persistenza spunte in `localStorage`, contatore avanzamento, Reset spunte e tasto "Copia Lista"; verificati `npm run build`, unit test Python e dry-run orchestratore; push eseguito su `origin/main` per deploy Vercel.
- **In Sospeso / Bug Noti:** Nessuno.
- **Prossimo Passo Immediato:** Alla prossima riapertura per estendere il piano pasti a due persone (Davide + Cecilia in gravidanza), aggiornare il prompt di `weekly_orchestrator.py` e lo schema di `current-week.json` senza mai riattivare chiamate Playwright verso Esselunga.
