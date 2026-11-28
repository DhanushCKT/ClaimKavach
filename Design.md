# ClaimKavach — Design & Architecture Documentation

> **Mission:** Empower Indian families at hospital billing desks to decode sudden TPA claim deductions against dense health insurance policies, catch IRDAI-prohibited unbundled billing and illegal proportionate cuts, verify every figure before acting, and walk away with plain-language regional voice briefs and evidence-backed dispute kits.

---

## 1. End-to-End Multi-Model Architecture (November 2026 Gemini Stack)

All model IDs are centralized exclusively in `src/config/models.ts`. Server-side clients live in `server/config/genaiClients.ts` with a dedicated stable `v1` client and a dedicated `v1beta` client (`apiVersion: "v1beta"`).

| Stage | Module | Model / Engine | API Surface | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **1. Progressive Input Triage** | `server/features/triageGate.ts` | `gemini-decision-1` | `v1beta` `decisions.create` | Gates photo legibility (`noul`), document type (`choice` with mandatory `"other"` catch-all + `.confidence`), and urgency (`score`) concurrently per file with bounded SHA-256 session caching (~450 ms first-file feedback). |
| **2. Cross-Doc Extraction** | `server/features/docExtractor.ts` | `gemini-4-neon` | `v1` `models.generateContent` (`ThinkingLevel.MEDIUM`, `responseSchema`) | Reads full policy PDF + itemized hospital bill + TPA settlement letter simultaneously in 1M context with low-latency `MEDIUM` thinking and bounded session caching, outputting verbatim policy clause quotes + page numbers. |
| **3. Deterministic IRDAI Audit** | `src/engine/irdaiAuditEngine.ts` & `backend/features/audit_engine.py` | Local TypeScript & Python | Deterministic (<5 ms) | Executes all 5 published IRDAI rules live on extraction and instantaneously on every human edit in Screen 2. |
| **4. Human Verification Gate** | `src/components/VerificationGateScreen.tsx` | Interactive UI | Mandatory Safety Boundary | Locks all dispute letters, Excel/PDF exports, and regional voice audio until the user reviews & explicitly confirms policy clauses and bill items. |
| **5a. Vernacular Family Brief** | `server/features/vernacularBrief.ts` | `gemini-4-hydrogen` | `v1` `models.generateContent` (`ThinkingLevel.MEDIUM`, stateless) | Auto-prefetches on Screen 3 unlock with a concise 60–80 word desk script and bounded SHA-256 session cache across 6 Indian languages. |
| **5b. Output Compliance Gate** | `server/features/triageGate.ts` | `gemini-decision-1` | `v1beta` `decisions.create` | Verifies generated drafts stay grounded in audited rupee figures and IRDAI circulars without guaranteeing legal outcomes or giving clinical advice. |
| **6. Studio Regional Audio** | `server/features/voiceExplainer.ts` | `gemini-3.8-flash-tts` | `v1beta` `models.generateContent` (`responseModalities: ['AUDIO']`) | Synthesizes calm regional WAV voice playback with SHA-256 caching and RIFF/WAV header guard. |
| **7. Async Dispute Evidence Kit** | `server/features/disputeKitSandbox.ts` | `antigravity-preview-09-2026` | `v1beta` `interactions.create` (`environment: "remote"`, `background: true`) | Non-blocking Google-hosted Linux sandbox that independently cross-verifies Python math and drafts formal Hospital & TPA/Ombudsman escalation emails. |
| **8. Multi-Turn Claim Assistant** | `server/features/claimChat.ts` & `src/components/ClaimChatDrawer.tsx` | `gemini-4-hydrogen` (`Fast Guide`) / `gemini-4-neon` (`Deep Policy Check`) | `v1` `ai.chats.create` + `sendMessageStream` (SSE) | Slide-over multi-turn conversational chatbot maintaining full history, grounded in published IRDAI circulars and the active deterministic claim audit, streaming token-by-token over SSE. |
| **Instant Exports** | `server/features/exportGenerators.ts` | ExcelJS & PDFKit | Local (<100 ms) | Generates downloadable formula-backed `.xlsx` audit workbook and formal Dispute Summary `.pdf`. |

---

## 2. Deterministic IRDAI Audit Rules

Grounded in published circulars (`src/data/irdaiAnnexureI.ts` & `backend/data/irdai_annexure_i.json`):
- **`IRDAI/HLT/REG/CIR/76/09/2019` (27 Sep 2019):** Annexure I List I (68 optional consumables), List II (37 room-subsumed items), List III (23 procedure-subsumed items), List IV (18 treatment-subsumed items).
- **`IRDAI/HLT/REG/CIR/151/06/2020` (11 Jun 2020):** Clauses 4, 6 & 7 prohibiting proportionate deductions on ICU, Pharmacy & Medicines, Medical Implants, Diagnostics/Labs, and Fixed Packages.

1. **Rule 1 — Arithmetic & Same-Day Duplicates:** Flags `qty * unit_price != billed_amount`, grand-total mismatches, and duplicate same-day pharmacy/diagnostic entries.
2. **Rule 2 — Hospital Subsumed Charges (Lists II/III/IV):** Flags unbundled admission kits, housekeeping, surgical blades/gauze/cotton, and registration/MRD charges.
3. **Rule 3 — Missed Consumables Rider (List I):** Flags wrongful TPA deductions on List I consumables when `has_consumables_rider = true`.
4. **Rule 4 — Illegal Proportionate Deduction Over-Reach:** Computes `1 - (eligible / actual)` safely (handling category-based null room caps) and flags every rupee proportionally deducted from exempt categories.
5. **Rule 5 — Co-Pay Ordering Check:** Verifies policy co-payment is computed strictly on the net admissible amount *after* valid non-payable and room-rent deductions, never on the gross invoice total.

---

## 3. Clinical & Legal Safety Boundaries
- Explicit confirmation on Screen 2 is mandatory before Screen 3 (Action Kit, Voice Audio, and Dispute Downloads) unlocks.
- Persistent safety banner displayed across audit and action screens: *"For caregiver and policyholder understanding only—verify billing disputes with your hospital desk, TPA, or insurer, and confirm any clinical or discharge changes with your doctor or pharmacist."*
- All Gemini SDK calls execute strictly server-side using `process.env.GEMINI_API_KEY`; sanitized telemetry logs (model, apiVersion, config, latency, summary—with zero image/audio bytes) are emitted to both server logs and the browser console.
