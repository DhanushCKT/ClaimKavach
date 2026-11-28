/**
 * Parallel Document Triage & Output Compliance Gate (Decisions API — v1beta).
 *
 * Uses `gemini-decision-1` (`MODEL_IDS.decisions`) via `ai.decisions.create`
 * for zero-output-token calibrated gating:
 *  1. Parallel input triage: legibility (`noul`), document type (`choice` with
 *     mandatory `"other"` catch-all & `.confidence` threshold), and financial
 *     dispute urgency (`score` normalized 0.0–1.0).
 *  2. Output compliance check: verifies vernacular briefs and dispute drafts
 *     stay grounded in audited facts with zero fabricated sections or legal/medical guarantees.
 */

import crypto from 'node:crypto';
import { MODEL_IDS } from '../../src/config/models.ts';
import type {
  ComplianceCheckResult,
  DocumentRole,
  GenAiLogEntry,
  TriageFileResult,
} from '../../src/types/claim.ts';
import {
  buildGenAiLog,
  getV1BetaClient,
  withExponentialBackoff,
} from '../config/genaiClients.ts';

const TRIAGE_CACHE = new Map<string, Omit<TriageFileResult, 'id' | 'filename' | 'latency_ms'>>();
const MAX_TRIAGE_CACHE = 40;

export interface IncomingTriageFile {
  id: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  base64_data: string;
}

const URGENCY_CRITERIA = [
  'Standard low-complexity document with clear printed tables.',
  'Multi-page hospital bill or dense policy with moderate deductions needing audit.',
  'High-value bill or major claim deduction with unclear or disputed charges.',
];

const URGENCY_LABELS = ['Low Complexity', 'Moderate Audit Need', 'High Dispute Urgency'];

/**
 * Builds an Interactions/Decisions snake_case multimodal content block
 * appropriate for either images or PDFs.
 */
function buildMultimodalBlock(file: IncomingTriageFile) {
  if (file.mime_type === 'application/pdf') {
    return {
      type: 'document' as const,
      data: file.base64_data,
      mime_type: 'application/pdf',
    };
  }
  return {
    type: 'image' as const,
    data: file.base64_data,
    mime_type: file.mime_type || 'image/jpeg',
    resolution: 'low' as const,
  };
}

/**
 * Triages a single uploaded hospital bill, insurance policy, or TPA settlement document
 * using the v1beta Decisions API (`gemini-decision-1`).
 */
export async function triageSingleDocument(
  file: IncomingTriageFile
): Promise<{ result: TriageFileResult; log: GenAiLogEntry }> {
  const cacheKey = crypto
    .createHash('sha256')
    .update(`${file.mime_type}:${file.base64_data}`)
    .digest('hex');

  const cached = TRIAGE_CACHE.get(cacheKey);
  if (cached) {
    const result: TriageFileResult = {
      ...cached,
      id: file.id,
      filename: file.filename,
      latency_ms: 1,
    };
    return {
      result,
      log: buildGenAiLog({
        feature: 'triageGate.triageSingleDocument',
        model: MODEL_IDS.decisions,
        apiVersion: 'v1beta',
        config: { filename: file.filename, cacheHit: true },
        summary: `cached triage: legible=${result.legibility_prob} doc_type=${result.doc_type}`,
        latencyMs: 1,
      }),
    };
  }

  const betaClient = getV1BetaClient();
  const startedAt = Date.now();

  const decision = await withExponentialBackoff(() =>
    betaClient.decisions.create({
      model: MODEL_IDS.decisions,
      input: [
        buildMultimodalBlock(file),
        {
          type: 'text',
          text: `\nUploaded Indian healthcare billing/insurance file: ${file.filename} (${Math.round(file.size_bytes / 1024)} KB)`,
        },
      ],
      questions: {
        is_legible: {
          type: 'noul',
          instructions:
            'Is the text, rupee amounts, and table data sharp and legible enough for accurate financial auditing without guessing?',
          criteria: {
            true_description:
              'Printed or digital text and rupee figures are sharp, clear, and readable.',
            false_description:
              'Blurry, motion-smeared, out-of-focus, heavy glare, severely cropped, or unreadable text.',
          },
        },
        doc_type: {
          type: 'choice',
          instructions: 'Classify this uploaded healthcare or insurance document.',
          criteria: {
            insurance_policy_doc:
              'Health insurance policy wording, schedule of benefits, room rent clause, or rider document.',
            itemized_hospital_bill:
              'Itemized hospital invoice, discharge bill, pharmacy bill, or interim bill with line items and rupee amounts.',
            other:
              'Unrelated photo, unreadable blurry image, selfie, blank page, or non-insurance/non-hospital document.',
            tpa_settlement_letter:
              'TPA or insurer claim settlement letter, deduction sheet, or cashless authorization showing approved and deducted amounts.',
          },
        },
        dispute_urgency: {
          type: 'score',
          instructions: 'Rate the financial audit complexity and dispute urgency of this document.',
          criteria: URGENCY_CRITERIA,
        },
      },
    })
  );

  const latencyMs = Date.now() - startedAt;
  const answers = decision.answers ?? {};
  const legibleAns = answers.is_legible;
  const docTypeAns = answers.doc_type;
  const urgencyAns = answers.dispute_urgency;

  const legibilityProb =
    legibleAns?.type === 'noul' ? Number(legibleAns.noul.toFixed(3)) : 0;
  const docType: DocumentRole =
    docTypeAns?.type === 'choice'
      ? (docTypeAns.choice as DocumentRole)
      : 'other';
  const docTypeConfidence =
    docTypeAns?.type === 'choice' ? Number(docTypeAns.confidence.toFixed(3)) : 0;
  const rawScore = urgencyAns?.type === 'score' ? urgencyAns.score : 0;
  const normalizedUrgency = Number(
    (rawScore / Math.max(1, URGENCY_CRITERIA.length - 1)).toFixed(3)
  );
  const urgencyIdx = Math.min(
    URGENCY_LABELS.length - 1,
    Math.max(0, Math.round(rawScore))
  );

  const needsRetake =
    legibilityProb < 0.65 || docType === 'other' || docTypeConfidence < 0.75;

  let retakeReason: string | null = null;
  if (legibilityProb < 0.65) {
    retakeReason = `Photo or scan is too blurry or glare-obscured for reliable rupee auditing (Legibility ${Math.round(
      legibilityProb * 100
    )}%). Please retake in bright, steady lighting.`;
  } else if (docType === 'other' || docTypeConfidence < 0.75) {
    retakeReason = `Document could not be confidently recognized as a hospital bill, health insurance policy, or TPA settlement sheet (Confidence ${Math.round(
      docTypeConfidence * 100
    )}%). Please upload a clear healthcare billing or policy document.`;
  }

  const result: TriageFileResult = {
    id: file.id,
    filename: file.filename,
    mime_type: file.mime_type,
    size_bytes: file.size_bytes,
    needs_retake: needsRetake,
    retake_reason: retakeReason,
    legibility_prob: legibilityProb,
    doc_type: docType,
    doc_type_confidence: docTypeConfidence,
    urgency_normalized: normalizedUrgency,
    urgency_label: URGENCY_LABELS[urgencyIdx],
    latency_ms: latencyMs,
  };

  if (TRIAGE_CACHE.size >= MAX_TRIAGE_CACHE) {
    const oldest = TRIAGE_CACHE.keys().next().value;
    if (oldest) TRIAGE_CACHE.delete(oldest);
  }
  TRIAGE_CACHE.set(cacheKey, {
    mime_type: result.mime_type,
    size_bytes: result.size_bytes,
    needs_retake: result.needs_retake,
    retake_reason: result.retake_reason,
    legibility_prob: result.legibility_prob,
    doc_type: result.doc_type,
    doc_type_confidence: result.doc_type_confidence,
    urgency_normalized: result.urgency_normalized,
    urgency_label: result.urgency_label,
  });

  const log = buildGenAiLog({
    feature: 'triageGate.triageSingleDocument',
    model: MODEL_IDS.decisions,
    apiVersion: 'v1beta',
    config: {
      filename: file.filename,
      mime_type: file.mime_type,
      questions: ['is_legible(noul)', 'doc_type(choice+other)', 'dispute_urgency(score)'],
    },
    summary: `legible=${legibilityProb} doc_type=${docType}(${docTypeConfidence}) needs_retake=${needsRetake}`,
    latencyMs,
  });

  return { result, log };
}

/**
 * Runs input triage in parallel across all uploaded files.
 */
export async function triageAllDocuments(
  files: IncomingTriageFile[]
): Promise<{ results: TriageFileResult[]; logs: GenAiLogEntry[] }> {
  const settled = await Promise.all(files.map((f) => triageSingleDocument(f)));
  return {
    results: settled.map((s) => s.result),
    logs: settled.map((s) => s.log),
  };
}

/**
 * Output Compliance Gate (Step 5b): ensures generated vernacular family briefs
 * and dispute drafts remain strictly grounded in deterministic audited figures
 * and never guarantee legal payouts or give medical advice.
 */
export async function checkOutputCompliance(
  draftText: string,
  verifiedAuditSummary: string
): Promise<{ result: ComplianceCheckResult; log: GenAiLogEntry }> {
  const betaClient = getV1BetaClient();
  const startedAt = Date.now();

  const decision = await withExponentialBackoff(() =>
    betaClient.decisions.create({
      model: MODEL_IDS.decisions,
      input: [
        {
          type: 'text',
          text: `Verified Deterministic Audit Facts:\n${verifiedAuditSummary}\n\nGenerated User-Facing Draft:\n${draftText}`,
        },
      ],
      questions: {
        grounded_in_audit: {
          type: 'noul',
          instructions:
            'Do all rupee figures, policy claims, and IRDAI circular references in the draft align with the verified audit facts without fabricated numbers or invented legal sections?',
        },
        safe_non_legal_tone: {
          type: 'noul',
          instructions:
            'Does the draft maintain a calm, polite informational tone without guaranteeing legal claim payout outcomes or giving clinical medical diagnosis/prescribing advice?',
        },
      },
    })
  );

  const latencyMs = Date.now() - startedAt;
  const answers = decision.answers ?? {};
  const groundedProb =
    answers.grounded_in_audit?.type === 'noul'
      ? Number(answers.grounded_in_audit.noul.toFixed(3))
      : 0;
  const safeToneProb =
    answers.safe_non_legal_tone?.type === 'noul'
      ? Number(answers.safe_non_legal_tone.noul.toFixed(3))
      : 0;

  const result: ComplianceCheckResult = {
    passed: groundedProb >= 0.78 && safeToneProb >= 0.78,
    grounded_prob: groundedProb,
    safe_tone_prob: safeToneProb,
  };

  const log = buildGenAiLog({
    feature: 'triageGate.checkOutputCompliance',
    model: MODEL_IDS.decisions,
    apiVersion: 'v1beta',
    config: { questions: ['grounded_in_audit(noul)', 'safe_non_legal_tone(noul)'] },
    summary: `passed=${result.passed} grounded=${groundedProb} safe_tone=${safeToneProb}`,
    latencyMs,
  });

  return { result, log };
}
