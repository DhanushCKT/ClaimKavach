/**
 * Multi-Turn Streaming Gemini Claim Assistant (`gemini-4-hydrogen` & `gemini-4-neon`, v1).
 *
 * Uses `@google/genai` `ai.chats.create` + `chat.sendMessageStream` to deliver
 * low-latency token-by-token billing desk & IRDAI guidance with persistent
 * conversation history and role-specific system instructions.
 *
 * Strict Gemini 4 API Compliance:
 *  - Uses ONLY centralized IDs from `src/config/models.ts` (`fast_workhorse` / `frontier_fast`).
 *  - Uses stable `v1` client with `thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM }`.
 *  - NEVER passes `temperature`, `topP`, `topK`, `thinkingBudget`, or `MINIMAL`.
 */

import { ThinkingLevel, type GenerateContentResponse } from '@google/genai';
import { MODEL_IDS } from '../../src/config/models.ts';
import { formatInr } from '../../src/engine/irdaiAuditEngine.ts';
import type {
  ChatClaimContext,
  ChatMode,
  GenAiLogEntry,
} from '../../src/types/claim.ts';
import {
  ApiRouteError,
  buildGenAiLog,
  getV1Client,
} from '../config/genaiClients.ts';

export interface IncomingChatTurn {
  role: 'user' | 'model';
  text: string;
}

const MAX_HISTORY_TURNS = 30;
const MAX_MESSAGE_CHARS = 4000;

/**
 * Validates and sanitizes incoming multi-turn chat history before sending to Gemini.
 */
export function validateChatPayload(body: unknown): {
  turns: IncomingChatTurn[];
  mode: ChatMode;
  claimContext: ChatClaimContext | null;
} {
  const raw = (body ?? {}) as Record<string, unknown>;
  const mode: ChatMode = raw.mode === 'deep' ? 'deep' : 'fast';

  if (!Array.isArray(raw.messages) || raw.messages.length === 0) {
    throw new ApiRouteError(400, 'Please enter a message to ask the Claim Assistant.');
  }

  const trimmedSlice = raw.messages.slice(-MAX_HISTORY_TURNS);
  const turns: IncomingChatTurn[] = trimmedSlice.map((entry, idx) => {
    const item = (entry ?? {}) as Record<string, unknown>;
    const role = item.role === 'model' ? 'model' : item.role === 'user' ? 'user' : null;
    if (!role) {
      throw new ApiRouteError(400, `Invalid message role at index ${idx}.`);
    }
    const text = typeof item.text === 'string' ? item.text.trim() : '';
    if (!text) {
      throw new ApiRouteError(400, `Message at index ${idx} cannot be empty.`);
    }
    if (text.length > MAX_MESSAGE_CHARS) {
      throw new ApiRouteError(
        400,
        `Message exceeds maximum length of ${MAX_MESSAGE_CHARS} characters.`
      );
    }
    return { role, text };
  });

  if (turns[turns.length - 1]?.role !== 'user') {
    throw new ApiRouteError(400, 'The latest chat turn must be a user message.');
  }

  let claimContext: ChatClaimContext | null = null;
  if (raw.claimContext && typeof raw.claimContext === 'object') {
    const ctx = raw.claimContext as Record<string, unknown>;
    const rawFindings = Array.isArray(ctx.findings) ? ctx.findings.slice(0, 20) : [];
    claimContext = {
      hospital_name: String(ctx.hospital_name || 'Hospital').slice(0, 140),
      insurer_name: String(ctx.insurer_name || 'Insurer').slice(0, 140),
      claim_number: ctx.claim_number ? String(ctx.claim_number).slice(0, 80) : undefined,
      is_confirmed: Boolean(ctx.is_confirmed),
      total_billed_inr: Number(ctx.total_billed_inr) || 0,
      tpa_approved_inr: Number(ctx.tpa_approved_inr) || 0,
      out_of_pocket_gap_inr: Number(ctx.out_of_pocket_gap_inr) || 0,
      hospital_challenge_inr: Number(ctx.hospital_challenge_inr) || 0,
      tpa_challenge_inr: Number(ctx.tpa_challenge_inr) || 0,
      total_recoverable_inr: Number(ctx.total_recoverable_inr) || 0,
      room_rent_limit_per_day_inr:
        ctx.room_rent_limit_per_day_inr === null || ctx.room_rent_limit_per_day_inr === undefined
          ? null
          : Number(ctx.room_rent_limit_per_day_inr),
      actual_room_rent_per_day_inr: Number(ctx.actual_room_rent_per_day_inr) || 0,
      has_consumables_rider: Boolean(ctx.has_consumables_rider),
      copay_percent: Number(ctx.copay_percent) || 0,
      room_rent_clause_quote: ctx.room_rent_clause_quote
        ? String(ctx.room_rent_clause_quote).slice(0, 320)
        : undefined,
      consumables_clause_quote: ctx.consumables_clause_quote
        ? String(ctx.consumables_clause_quote).slice(0, 320)
        : undefined,
      findings: rawFindings.map((f) => {
        const row = (f ?? {}) as Record<string, unknown>;
        const target =
          row.target === 'hospital' || row.target === 'tpa' || row.target === 'both'
            ? row.target
            : 'tpa';
        return {
          target,
          item_description: String(row.item_description || '').slice(0, 160),
          recoverable_inr: Number(row.recoverable_inr) || 0,
          circular_ref: String(row.circular_ref || '').slice(0, 120),
          explanation: String(row.explanation || '').slice(0, 300),
        };
      }),
    };
  }

  return { turns, mode, claimContext };
}

/**
 * Builds the role-grounded ClaimKavach system instruction incorporating current
 * deterministic audit context when available.
 */
function buildSystemInstruction(mode: ChatMode, claimContext: ChatClaimContext | null): string {
  const baseRole = [
    'You are the ClaimKavach Billing Desk & IRDAI Assistant—a calm, precise Indian health insurance claim advisor helping families at hospital discharge desks.',
    mode === 'deep'
      ? 'MODE: Deep Policy Check — give structured clause-by-clause reasoning, exact IRDAI circular citations, and concrete escalation steps.'
      : 'MODE: Fast Guide — give crisp, direct, scannable answers (3–6 short bullets or 1–2 concise paragraphs) that a caregiver can read and use at a hospital desk in under 30 seconds.',
    'GROUNDING & SAFETY RULES:',
    '1. Cite ONLY published Indian IRDAI regulations: IRDAI/HLT/REG/CIR/76/09/2019 (Annexure I Lists I–IV subsumed charges & optional List I consumables) and IRDAI/HLT/REG/CIR/151/06/2020 (Proportionate Deduction Norms — Clauses 4, 6 & 7 exempting ICU, pharmacy/medicines, medical implants/devices, diagnostics, and fixed packages).',
    '2. NEVER fabricate IRDAI section numbers, NEVER guarantee legal claim payouts, and NEVER give clinical diagnosis or medical treatment advice.',
    '3. Format Indian currency cleanly (e.g., ₹38,400). Use plain language with short bullet points; avoid raw markdown tables or code blocks.',
    '4. When relevant, remind the caregiver to confirm discharge or clinical decisions with their doctor/pharmacist and billing revisions directly with the hospital desk or TPA.',
  ];

  if (!claimContext) {
    baseRole.push(
      'ACTIVE CLAIM CONTEXT: No bill has been audited yet. Answer general Indian health insurance, TPA deduction, IRDAI Annexure I, and Ombudsman grievance questions clearly, and mention they can upload their bill/policy or load Ananya’s demo case for exact line-item numbers.'
    );
    return baseRole.join('\n');
  }

  const findingsLines =
    claimContext.findings.length > 0
      ? claimContext.findings
          .map(
            (f, idx) =>
              `  ${idx + 1}. [${f.target.toUpperCase()}] ${f.item_description}: ${formatInr(
                f.recoverable_inr
              )} (${f.circular_ref}) — ${f.explanation}`
          )
          .join('\n')
      : '  None flagged.';

  baseRole.push(
    '',
    `ACTIVE CLAIM CONTEXT (${claimContext.is_confirmed ? 'Policyholder Confirmed' : 'Under Review — Remind user to confirm on Screen 2 before submitting formal disputes'}):`,
    `- Hospital: ${claimContext.hospital_name}`,
    `- Insurer: ${claimContext.insurer_name}${claimContext.claim_number ? ` | Claim: ${claimContext.claim_number}` : ''}`,
    `- Total Billed: ${formatInr(claimContext.total_billed_inr)} | TPA Approved: ${formatInr(claimContext.tpa_approved_inr)} | Out-of-Pocket Gap: ${formatInr(claimContext.out_of_pocket_gap_inr)}`,
    `- Audited Recoverable Flags: ${formatInr(claimContext.total_recoverable_inr)} total (Hospital Desk: ${formatInr(claimContext.hospital_challenge_inr)} | TPA / Insurer: ${formatInr(claimContext.tpa_challenge_inr)})`,
    `- Room Rent: Actual ${formatInr(claimContext.actual_room_rent_per_day_inr)}/day vs Policy Cap ${claimContext.room_rent_limit_per_day_inr ? `${formatInr(claimContext.room_rent_limit_per_day_inr)}/day` : 'Category-based / None'}`,
    `- Consumables Rider Active: ${claimContext.has_consumables_rider ? 'Yes' : 'No'} | Co-Pay: ${claimContext.copay_percent}%`,
    claimContext.room_rent_clause_quote
      ? `- Policy Room Clause: "${claimContext.room_rent_clause_quote}"`
      : '',
    claimContext.consumables_clause_quote
      ? `- Policy Consumables Clause: "${claimContext.consumables_clause_quote}"`
      : '',
    '- Deterministic Audit Findings:',
    findingsLines,
    'Use ONLY these exact rupee figures when referencing this claim.'
  );

  return baseRole.filter(Boolean).join('\n');
}

/**
 * Streams a multi-turn Gemini chat reply via async callback per chunk, returning
 * latency metrics and a sanitized GenAI log entry on completion.
 */
export async function streamClaimChatReply(params: {
  turns: IncomingChatTurn[];
  mode: ChatMode;
  claimContext: ChatClaimContext | null;
  onChunk: (text: string) => void;
}): Promise<{ fullText: string; ttftMs: number; latencyMs: number; log: GenAiLogEntry }> {
  const { turns, mode, claimContext, onChunk } = params;
  const v1Client = getV1Client();
  const model = mode === 'deep' ? MODEL_IDS.frontier_fast : MODEL_IDS.fast_workhorse;
  const startedAt = Date.now();

  const priorTurns = turns.slice(0, -1);
  const latestMessage = turns[turns.length - 1].text;

  // Ensure history starts with a user turn (Gemini chat invariant)
  const firstUserIdx = priorTurns.findIndex((t) => t.role === 'user');
  const cleanPrior = firstUserIdx >= 0 ? priorTurns.slice(firstUserIdx) : [];

  const history = cleanPrior.map((turn) => ({
    role: turn.role,
    parts: [{ text: turn.text }],
  }));

  const chat = v1Client.chats.create({
    model,
    history,
    config: {
      systemInstruction: buildSystemInstruction(mode, claimContext),
      thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
    },
  });

  const stream = await chat.sendMessageStream({
    message: latestMessage,
  });

  let fullText = '';
  let ttftMs = 0;

  for await (const chunk of stream) {
    const c = chunk as GenerateContentResponse;
    const delta = c.text || '';
    if (delta) {
      if (ttftMs === 0) {
        ttftMs = Date.now() - startedAt;
      }
      fullText += delta;
      onChunk(delta);
    }
  }

  const latencyMs = Date.now() - startedAt;
  if (ttftMs === 0) ttftMs = latencyMs;

  const log = buildGenAiLog({
    feature: 'claimChat.streamClaimChatReply',
    model,
    apiVersion: 'v1',
    config: {
      mode,
      thinkingLevel: 'MEDIUM',
      historyTurns: cleanPrior.length,
      hasClaimContext: Boolean(claimContext),
      streaming: true,
    },
    summary: `streamed ${fullText.length} chars (ttft=${ttftMs}ms, total=${latencyMs}ms)`,
    latencyMs,
  });

  return { fullText, ttftMs, latencyMs, log };
}
