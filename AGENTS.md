# AGENTS.md — Meal Planner Dashboard

## Panoramica Progetto
Web dashboard Next.js (`https://meal-planner-dashboard-gold.vercel.app`) e orchestratore settimanale del venerdì (`\MealPlannerWeeklyOrchestrator`) per il piano alimentare di Davide Braghiroli e Cecilia Laker Pizzi (protocolli Dott.ssa Elena Caglioni), inventario domestico persistente e lista della spesa interattiva.

- **Stack e File Principali**:
  - `src/app/`, `src/components/` (`DashboardShell.tsx`, `Header.tsx`, `CartModal.tsx`, `InventoryModal.tsx`, `DayView.tsx`, `RecipeDrawer.tsx`) — Next.js App Router, Tailwind CSS, deploy Vercel via `Git-as-CMS`.
  - `src/data/current-week.json` — Piano pasti settimanale e lista della spesa raggruppata.
  - `src/data/inventory.json` — Inventario persistente di frigo, freezer, dispensa, casa/detersivi, articoli riservati e consegne in arrivo (`pending_deliveries`).
  - `src/data/preferences.json` — Preferenze alimentari separate per Davide e Cecilia (inclusi vincoli gravidanza/toxo-negatività e modalità spesa differenziata vs condivisa).
  - `src/data/esselunga_catalog_prices.json` — Storico prezzi reali e codici catalogo Esselunga estratti dagli scontrini verificati.
  - `scripts/weekly_orchestrator.py` & `scripts/run_weekly.bat` — Generazione piano settimanale (`--skip-cart`), push GitHub/Vercel e alert Telegram.
  - `scripts/esselunga_cart_filler.py` — Legacy script Playwright **DISATTIVATO**.

## Regole Operative
1. **Divieto Assoluto Automazione/Scraping Esselunga**: NON lanciare `esselunga_cart_filler.py` né interrogare `spesaonline.esselunga.it` / `www.esselunga.it` tramite Playwright o browser headless. Il firewall perimetrale Esselunga (`185.96.117.x`) mette in quarantena temporanea l'IP pubblico di casa TIM a ogni run automatico.
2. **Modalità Ufficiale Orchestratore**: `scripts/run_weekly.bat` e `scripts/weekly_orchestrator.py` girano sempre con `--skip-cart` attivo di default: generano esclusivamente menù settimanale, ricette e lista della spesa interattiva sulla dashboard Vercel, lasciando l'inserimento nel carrello Esselunga all'utente.
3. **Zero Prodotti Generici ("A o B")**: Nella lista della spesa e nelle ricette NON inserire mai voci ambigue tipo `"cavolfiore/broccolo + verza o zucca"` o `"farro o riso"`. Ogni voce della lista deve indicare il singolo prodotto preciso e univoco Esselunga che verrà poi usato esattamente nelle ricette della settimana.
4. **Ricette Guidate dallo Scontrino Reale & Durata ~7 Giorni**: Ogni settimana la spesa deve coprire circa 7 giorni. Quando Davide invia lo scontrino reale Esselunga del sabato, aggiornare immediatamente le ricette della settimana in `src/data/current-week.json` e `src/data/inventory.json` in base a ciò che è stato effettivamente acquistato (spesso diverso dalla lista iniziale).
5. **Data di Arrivo Consegna / Ritiro Locker (`pending_deliveries` / `available_from`)**: Chiedere o registrare sempre quando la spesa dello scontrino entra fisicamente in casa (spesso il giorno dopo o 2 giorni dopo per ordine/ritiro al Locker). NON pianificare mai ricette nei giorni precedenti all'ingresso effettivo di quegli ingredienti in casa.
6. **Workflow Inventario del Sabato (`Dispensa`)**: Ogni sabato (quando Davide invia foto o scontrini in `G:\Il mio Drive\Assistente Personale\File utili per Jarvis\Dispensa`), verificare tutti gli articoli, aggiornare `src/data/inventory.json` (esposto direttamente nell'Header della dashboard tramite il pulsante **Dispensa**), eliminare le foto ormai inventariate dalla cartella Drive lasciandola vuota e pronta per il giro successivo, e pushare su Vercel.
7. **Preferenze Separate Davide & Cecilia (`src/data/preferences.json`)**:
   - **Davide**: NON ama **merluzzo**, **nasello**, **fiocchi di latte** né **farro** (mai inserirli; per il pesce preferire orata, branzino, salmone fresco, trota salmonata o tonno).
   - **Cecilia**: NON ama **fiocchi di latte**; regole gravidanza/toxo-negativa (zero affettati crudi, zero pesce crudo/affumicato, solo latticini pastorizzati, carni/uova ben cotte).
   - **Modalità Spesa**: Tenere sempre aggiornato `preferences.json` per supportare sia spese differenziate (articoli diversi quando i gusti divergono) sia spese condivise basate su ciò che piace a Cecilia e va bene anche a Davide.
8. **Memoria Storica Prezzi & Catalogo Esselunga (`src/data/esselunga_catalog_prices.json`)**: A ogni nuovo scontrino Esselunga ricevuto, memorizzare nomi esatti dei prodotti, formati, codici e prezzi reali pagati/di listino per affinare progressivamente le stime economiche e la coerenza col catalogo reale Esselunga.
9. **Stagionalità & Località (Km0 / Filiera Italiana)**: Privilegiare sempre frutta e verdura di stagione in Italia e quanto più locali possibile (es. mela trentina batte banana importata dal Centro Africa; evitare tropicali e ortaggi fuori stagione salvo esplicita richiesta).
10. **Verifica Obbligatoria Fattibilità Ricette vs Inventario (`inventory.json`)**: A ogni aggiornamento di `inventory.json` (foto o scontrino) e per ogni giorno del piano, verificare sempre che TUTTI gli ingredienti delle ricette proposte siano fisicamente presenti e disponibili in casa a quella data (mai proporre oggi piatti con ingredienti ancora in lista spesa o non ancora ritirati al Locker) e aggiornare subito le ricette non fattibili.
11. **Coerenza Visiva Foto–Piatto (`public/recipes/*.webp`)**: Le foto dei piatti devono sempre corrispondere esattamente al titolo e agli ingredienti della ricetta in `current-week.json` (mai lasciare foto di vecchie ricette come involtini su un piatto di penne). A ogni cambio di menù settimanale rigenerare o sostituire le immagini `.webp` che non combaciano.
12. **Feedback Pasti & Cooldown Esponenziale Combinazioni (`src/data/meal-feedback.json`)**: Prima di generare nuovi menù o inventari, leggere sempre `src/data/meal-feedback.json` (dopo `git pull`). Rispettare le combinazioni segnalate come sgradite fino alla data `retest_after` (backoff esponenziale: 1 anno → 2 anni → 4 anni → 8 anni...) **senza** escludere i singoli ingredienti presi separatamente.

## Stato Corrente & Passaggio di Consegne (Ultimo Aggiornamento: 30/11/2026)
- **Completato:** Implementate due spunte persistenti sotto ogni piatto in `MealCard.tsx` (`Segna mangiato` + `Non mi piace` combinazione), normalizzatore astratto di combinazioni con backoff esponenziale (`1y → 2y → 4y → 8y...`) in `src/lib/combination-normalizer.ts`, API route `/api/meal-feedback` (GitHub Contents API + `localStorage` cache + fallback locale) e integrazione in `weekly_orchestrator.py`.
- **In Sospeso / Bug Noti:** Configurare `GITHUB_TOKEN` (PAT con `contents:write` su `dedebraghi/meal-planner-dashboard`) nelle Environment Variables di Vercel per attivare il commit remoto automatico da mobile/browser.
- **Prossimo Passo Immediato:** Aggiungere `GITHUB_TOKEN` su Vercel e verificare un click di test in produzione.
