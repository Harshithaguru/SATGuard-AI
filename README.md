# SATGuard AI

AI-Powered Satellite Health Monitoring, Anomaly Injection Simulation, and Fault Diagnostics Mission Control Platform.

## Architecture

- **Frontend (`/src`)**: React 19 + Vite + Tailwind CSS v4 + Recharts + Lucide React.
- **Backend (`/server.ts`, `/server/*`)**: Express server streaming live satellite telemetry over Server-Sent Events (`/api/stream/telemetry`), managing authoritative fault injection physics (`/api/faults/inject`, `/api/faults/recover`), and running server-side Gemini diagnostics (`/api/ai/diagnose` using `@google/genai` `ai.interactions.create` with `gemini-helium`).
- **Database & Auth**: Firebase Authentication (Google Sign-In + Email/Password) and Firebase Firestore (`firebase-blueprint.json` & `firestore.rules`) with RBAC (`flight_director` and `telemetry_analyst`).
  - An optional PostgreSQL / Supabase DDL reference matching the same schema is included at `docs/postgres_schema_reference.sql`.

## Key Features (Simulated Telemetry Platform)

- **Realistic Simulated Satellite Profiles**: `SAT-ALPHA-01` (LEO Optical Reconnaissance, ~550 km), `SAT-BETA-04` (GEO Ka-band Communication, ~35,786 km), and `SAT-GAMMA-07` (SSO SAR Maritime Monitoring, ~680 km) — clearly labeled `SIMULATED TELEMETRY` across the top bar, charts, diagnostic reports, and CSV exports.
- **Evidence-Backed AI Fault Diagnostics**: Returns abnormal parameter deviation, telemetry trend delta, affected subsystem, ranked root-cause hypotheses, exact timestamp/log citations, explicit confidence score + confirmation needed, and ordered recovery playbooks (Gemini live diagnostics with deterministic fallback).
- **Predictive Maintenance Engine**: Computes rolling linear regression slope (`/hr`), moving average, and Estimated Time-to-Threshold (ETT) with preventive inspection actions.
- **Interactive Satellite Digital Twin**: Clickable SVG spacecraft (`Battery`, `Solar Panels`, `Reaction Wheels`, `Communication Antenna`) with live emerald/amber/pulsing-crimson state highlights and subsystem mini-panel.
- **Incident Lifecycle & Immutable Audit Trail**: Tracks `OPEN → INVESTIGATING → AWAITING_APPROVAL → RECOVERY_EXECUTED → RESOLVED`, searchable root-cause history per satellite, chronological timelines (`incident_events`), immutable Flight Director approval history (`approval_history`), and Before-and-After Recharts telemetry comparison graphs.
- **One-Click Guided Demo**: `SAT-ALPHA-01` Battery Drain walkthrough (`Inject Battery Drain` → `Run AI Investigation` → `Approve & Execute Recovery` → `Mission Health Restored – Simulated`).

## Folder Structure

```text
├── server.ts                         # Express entry point (SSE + REST + Vite middleware)
├── server/
│   ├── telemetryEngine.ts            # Live orbital physics, fault injection & reset engine
│   └── aiDiagnostics.ts              # Gemini Interactions API + structured fallback playbook
├── src/
│   ├── App.tsx                       # Protected routing, demo flow & incident lifecycle
│   ├── contexts/AuthContext.tsx      # Firebase Auth & RBAC profile hydration
│   ├── lib/firebase.ts               # Firebase SDK init & structured error handler
│   ├── lib/firestoreService.ts       # Typed Firestore CRUD (incidents, events, approvals)
│   ├── lib/predictiveEngine.ts       # Linear regression ETT, Digital Twin & CSV export
│   ├── lib/predictiveEngine.test.ts  # Unit tests (node:test) for predictive & twin logic
│   ├── types/orbital.ts              # Shared domain profiles, schemas & fault catalog
│   └── components/                   # Digital Twin, Predictive, Charts, Demo, AI, Audit views
├── firebase-blueprint.json           # Firestore schema blueprint
├── firestore.rules                   # Hardened RBAC security rules
├── security_spec.md                  # Data invariants & adversarial test spec
└── docs/postgres_schema_reference.sql
```

## Run Locally in VS Code

1. Install dependencies:
   ```bash
   npm install
   ```

2. Configure environment variables:
   ```bash
   cp .env.example .env
   ```
   - Set `GEMINI_API_KEY` in `.env` for live Gemini root-cause diagnostics. If omitted locally, `/api/ai/diagnose` returns a clearly labeled **`Engine: Deterministic Playbook (Fallback)`** response so demos continue smoothly.
   - Set `VITE_DEFAULT_DIRECTOR_EMAIL` (frontend) and `DEFAULT_DIRECTOR_EMAIL` (backend) to configure the default Flight Director email without hardcoding personal addresses in source files.

3. Configure Firebase Authentication providers:
   - Open the [Firebase Console](https://console.firebase.google.com/) for your project in `firebase-applet-config.json`.
   - Under **Authentication → Sign-in method**, ensure **Google** is enabled (enabled automatically by AI Studio).
   - To enable **Email/Password** sign-up/sign-in, toggle **Email/Password** ON and save. (Email/Password users must verify their email link to unlock Firestore writes.)

4. Run unit tests (optional verification):
   ```bash
   npx tsx --test src/lib/predictiveEngine.test.ts
   ```

5. Start the full-stack server (Express API + SSE + Vite dev client on port `3000`):
   ```bash
   npm run dev
   ```

6. Promote your initial Flight Director & seed satellite records:
   - New sign-ups default strictly to `telemetry_analyst` in `firestore.rules`.
   - For a fresh Firestore database, sign in once via Google Sign-In, then open **Firestore → `users/{your-uid}`** and set `role` to `"flight_director"` (this enforces authoritative server-side RBAC without hardcoding personal emails).
   - Click **Seed Fleet Data** in the banner at the top of the Overview dashboard to persist `SAT-ALPHA-01`, `SAT-BETA-04`, and `SAT-GAMMA-07` into Firestore.

## API Endpoints

- `GET /api/health` — Service health, `telemetry_mode: "SIMULATED"`, and active AI mode (`gemini-helium` or `fallback_playbook`).
- `GET /api/satellites` — Current fleet telemetry snapshot and recent logs.
- `GET /api/stream/telemetry` — Server-Sent Events (SSE) stream broadcasting telemetry ticks every `1.5s` plus fault/recovery/reset events.
- `POST /api/faults/inject` — Inject `THERMAL_RUNAWAY`, `BATTERY_DRAIN`, `REACTION_WHEEL_VIBRATION`, or `COMMS_BLACKOUT` and capture `beforeWindow`.
- `POST /api/faults/recover` — Restore a satellite to nominal baseline and capture `afterWindow` (Flight Director role required).
- `POST /api/ai/diagnose` — Generate structured evidence-backed root-cause report and recovery playbook.
- `POST /api/demo/reset` — Reset all simulated satellites back to nominal baselines (Flight Director role required).

## Deploying to Production

### 1. Deploy Firestore Security Rules
1. Install and sign in to the Firebase CLI:
   ```bash
   npm install -g firebase-tools
   firebase login
   ```
2. Select your Firebase project matching `firebase-applet-config.json` and deploy `firestore.rules`:
   ```bash
   firebase use <your-firebase-project-id>
   firebase deploy --only firestore:rules
   ```
   *(If you use a named Firestore database ID, configure it in `firebase.json` under `"firestore": { "database": "<your-database-id>", "rules": "firestore.rules" }` before deploying.)*

### 2. Single Service (Render / Railway / Cloud Run)
```bash
npm run build
NODE_ENV=production npm start
```
Set `GEMINI_API_KEY`, `DEFAULT_DIRECTOR_EMAIL`, `VITE_DEFAULT_DIRECTOR_EMAIL`, and `PORT` (defaults to `3000`) in your hosting provider's environment variables.

### 3. Split Deployment (Vercel Frontend + Render/Railway Backend)
1. **Backend (Render or Railway)**: Deploy the repo with build command `npm install` and start command `NODE_ENV=production npm start` (requires Node 22+, or use `npx tsx server.ts`). Configure `GEMINI_API_KEY`, `DEFAULT_DIRECTOR_EMAIL`, and `PORT`.
2. **Frontend (Vercel)**: Import the repo with build command `npm run build` and output directory `dist`. Set `VITE_DEFAULT_DIRECTOR_EMAIL`. The included `vercel.json` automatically rewrites SPA routes (`/(.*)` → `/index.html`) so page refreshes never return a 404.
3. For split origins, add an `/api/(.*)` rewrite rule in `vercel.json` pointing to your Render/Railway backend URL before the catch-all `/index.html` rewrite.

## CSV Exports
All telemetry exports include a top comment line (`# SIMULATED TELEMETRY — SATGuard AI`) and use the filename prefix `SIMULATED_SATGuard_<SATELLITE_ID>_telemetry.csv`.

## Security Notes

Please review and test `firestore.rules` thoroughly before opening your deployment to a wider organization. RBAC roles are validated directly against Firestore documents (never custom client claims), `approval_history` entries are immutable, and unverified email accounts are blocked from write operations.
