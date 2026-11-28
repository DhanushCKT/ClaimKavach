# ClaimKavach — Hospital Bill & Health Insurance Claim Auditor

ClaimKavach helps Indian families decode sudden TPA health insurance claim deductions at the hospital billing desk. Upload phone photos or PDFs of a hospital bill, health insurance policy, and TPA settlement letter to catch IRDAI-prohibited unbundled hospital charges and illegal proportionate deductions, verify every figure before acting, and generate regional-language voice explanations plus ready-to-send dispute kits.

> **Disclaimer:** For caregiver and policyholder understanding only—verify billing disputes with your hospital billing desk, TPA, or insurer, and confirm any clinical or discharge changes with your doctor or pharmacist.

---

## Features

- **Fast Input Triage (`gemini-decision-1`):** Rejects blurry or unreadable photos immediately and routes valid documents (hospital bill, insurance policy, TPA letter).
- **Cross-Document Extraction (`gemini-4-neon`):** Reads multi-page policies, itemized hospital bills, and TPA letters together, extracting verbatim room-rent, co-pay, and rider clauses with exact page numbers.
- **Deterministic IRDAI Audit Engine (`<5 ms`):** Runs 5 published IRDAI rules locally in TypeScript (with a Python mirror in `backend/features/audit_engine.py`)—recalculating live on every human edit with zero LLM arithmetic guessing:
  - Arithmetic & same-day duplicate billing checks
  - Hospital-subsumed charges (`IRDAI/HLT/REG/CIR/76/09/2019`, Annexure I Lists II, III & IV)
  - Missed List I Consumables Rider coverage
  - Illegal proportionate deductions on exempt ICU, Pharmacy, Implants & Diagnostics (`IRDAI/HLT/REG/CIR/151/06/2020`, Clauses 4, 6 & 7)
  - Co-payment calculation ordering (net admissible vs. gross bill)
- **Mandatory Human Verification Gate:** All dispute exports, letters, and regional voice playback remain locked until the user reviews and confirms extracted clauses and line items.
- **Multilingual Voice Brief & Streaming Assistant:** Plain-language briefs in 6 Indian languages (English, Hindi, Marathi, Tamil, Telugu, Kannada) via `gemini-4-hydrogen`, studio WAV playback via `gemini-3.8-flash-tts`, compliance gating via `gemini-decision-1`, and a slide-over streaming **Ask Assistant** drawer.
- **Instant & Sandbox Dispute Kits:** One-click formula-backed Excel workbook (`.xlsx`), Dispute Summary PDF (`.pdf`), and async remote sandbox dispute letters (`antigravity-preview-09-2026`).

---

## Prerequisites

- **Node.js `v22.14+`** (required for `npm start`, which runs `node server.ts` using Node 22 native TypeScript support)
- **npm `v10+`**
- A **Gemini API key** with access to the Gemini 4 stack models configured in `src/config/models.ts`
- *(Optional)* **Python `3.10+`** if you want to run the standalone Python audit engine or regenerate static demo PDFs/images locally

---

## Quick Start (Local Development)

### 1. Clone the repository

```bash
git clone <your-repo-url>
cd <your-repo-folder>
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Open `.env` and add your Gemini API key:

```env
GEMINI_API_KEY="your-actual-gemini-api-key"
APP_URL="http://localhost:3000"
```

> **Security note:** `GEMINI_API_KEY` is read strictly on the Express backend (`server/config/genaiClients.ts`) and is never exposed to the browser bundle. Never commit `.env` to version control.

### 4. Start the development server

```bash
npm run dev
```

Open **http://localhost:3000** in your browser.

---

## Try the Built-In Demo Case

You do not need your own medical bills to test the full end-to-end flow:

1. On **Screen 1 (`1. Upload & Triage`)**, click **`Load Ananya's Demo Case`**.
   - The blurry receipt (`01_blurry_receipt.jpg`) is rejected automatically while the itemized ₹2,85,000 cardiac bill, 15-page health policy PDF, and TPA settlement letter pass triage.
2. Click **`Extract Clauses & Run IRDAI Audit`**.
3. On **Screen 2 (`2. Verify & Audit`)**, review the verbatim policy citations and try editing any bill amount to see the deterministic IRDAI engine recalculate in `<5 ms`.
4. Check the confirmation checkbox and click **`Confirm Verified Figures & Unlock Action Kit`**.
5. On **Screen 3 (`3. Dispute Kit`)**, inspect the split recovery (**₹9,200 Hospital Desk** + **₹29,200 TPA Dispute** = **₹38,400**), play the regional voice guide, download the `.xlsx` / `.pdf` files, or open **`Ask Assistant`**.

---

## Production Build & Deployment

Build the frontend bundle and launch the production Node.js server:

```bash
npm run build
npm start
```

- `npm start` runs `node server.ts`, automatically serves the built static assets from `dist/`, and listens on `process.env.PORT || 3000` bound to `0.0.0.0` (ready for Cloud Run, Docker, or any Node 22 host).

---

## Available Scripts & Tests

| Command | Description |
| :--- | :--- |
| `npm run dev` | Starts the Express API + Vite dev middleware on `http://localhost:3000` |
| `npm run build` | Builds the production React + Tailwind frontend into `dist/` |
| `npm start` | Runs `node server.ts` in production mode (serves `dist/` + `/api/*`) |
| `npm run lint` | Runs TypeScript type-checking (`tsc --noEmit`) |
| `npx tsx --test src/engine/irdaiAuditEngine.test.ts server/features/claimChat.test.ts` | Runs the deterministic IRDAI audit engine and chat payload unit tests |

---

## Optional: Standalone Python Tools

The live web app runs completely on Node.js / TypeScript without needing Python. If you want to use the companion Python scripts separately:

```bash
# Install dependencies for the standalone Python IRDAI engine & demo asset generator
pip install openpyxl reportlab pillow

# Run the standalone Python IRDAI audit engine
python3 backend/features/audit_engine.py

# Regenerate static demo PDFs & blurry receipt into ./demo_assets/
python3 scripts/generate_demo_assets.py
```

---

## Project Structure

```text
├── server.ts                         # Express entry point (API routes + Vite dev / dist prod)
├── server/
│   ├── config/genaiClients.ts        # Server-side v1 & v1beta GoogleGenAI clients + retry logic
│   ├── demo/demoPack.ts              # Built-in Ananya ₹2,85,000 cardiac claim demo pack
│   └── features/
│       ├── triageGate.ts             # Input triage & output compliance (gemini-decision-1)
│       ├── docExtractor.ts           # Cross-doc extraction (gemini-4-neon)
│       ├── vernacularBrief.ts        # 6-language desk brief (gemini-4-hydrogen)
│       ├── voiceExplainer.ts         # Regional WAV synthesis (gemini-3.8-flash-tts)
│       ├── disputeKitSandbox.ts      # Async remote sandbox emails (antigravity-preview-09-2026)
│       ├── claimChat.ts              # Multi-turn streaming SSE Claim Assistant
│       └── exportGenerators.ts       # Local ExcelJS (.xlsx) & PDFKit (.pdf) exporters
├── src/
│   ├── config/models.ts              # Single source of truth for all Gemini model IDs
│   ├── data/irdaiAnnexureI.ts        # Published IRDAI circular rules & Annexure I lists
│   ├── engine/irdaiAuditEngine.ts    # <5 ms deterministic 5-rule IRDAI audit engine
│   ├── components/                   # 3-screen workflow UI, IRDAI reference & Chat drawer
│   └── services/claimApi.ts          # Frontend API client + client-side image downscaling
├── backend/                          # Companion Python IRDAI engine & Annexure I JSON
├── scripts/generate_demo_assets.py   # Offline Python demo PDF/JPG asset generator
└── Design.md                         # Full architecture & IRDAI rule documentation
```

---

## Troubleshooting

- **`GEMINI_API_KEY is not configured` (HTTP 503):** Verify `.env` exists at the project root and contains a valid `GEMINI_API_KEY` (not the placeholder `MY_GEMINI_API_KEY`), then restart `npm run dev`.
- **`node server.ts` fails on startup:** Confirm you are running **Node.js 22.14+** (`node -v`). Earlier Node versions do not natively strip TypeScript types when running `node server.ts`; use `npm run dev` (`tsx`) or upgrade to Node 22+.
- **Port `3000` already in use:** Start on another port with `PORT=3001 npm run dev` (or `PORT=3001 npm start`).
