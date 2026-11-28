/**
 * Stateless Turn 2 Vernacular Family Brief Generator (`gemini-4-hydrogen`, v1).
 *
 * Receives ONLY the human-confirmed ClaimBundle + deterministic IRDAI AuditReport
 * (zero anchoring from unconfirmed Turn 1 OCR guesses), generates a calm, plain-language
 * action brief in English, Hindi, Marathi, Tamil, Telugu, or Kannada, and gates
 * the output through `gemini-decision-1` (`checkOutputCompliance`).
 *
 * Strict Gemini 4 API Compliance:
 *  - Uses `MODEL_IDS.fast_workhorse` (`gemini-4-hydrogen`) via stable `v1` client.
 *  - Sets `thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM }` (never `MINIMAL`).
 *  - NEVER passes `temperature`, `topP`, `topK`, or `thinkingBudget`.
 */

import crypto from 'node:crypto';
import { ThinkingLevel, Type } from '@google/genai';
import { MODEL_IDS } from '../../src/config/models.ts';
import { formatInr } from '../../src/engine/irdaiAuditEngine.ts';
import type {
  AuditReport,
  ExtractedClaimBundle,
  GenAiLogEntry,
  SupportedLanguage,
  VernacularBriefResult,
} from '../../src/types/claim.ts';
import {
  ApiRouteError,
  buildGenAiLog,
  getV1Client,
  withExponentialBackoff,
} from '../config/genaiClients.ts';
import { checkOutputCompliance } from './triageGate.ts';

const BRIEF_CACHE = new Map<string, VernacularBriefResult>();
const MAX_BRIEF_CACHE = 24;

export const LANGUAGE_METADATA: Record<
  SupportedLanguage,
  { label: string; nativeLabel: string; promptName: string }
> = {
  'en-IN': { label: 'English (India)', nativeLabel: 'English', promptName: 'plain Indian English' },
  'hi-IN': { label: 'Hindi', nativeLabel: 'हिन्दी', promptName: 'natural, respectful Hindi (Devanagari script)' },
  'mr-IN': { label: 'Marathi', nativeLabel: 'मराठी', promptName: 'natural, respectful Marathi (Devanagari script)' },
  'ta-IN': { label: 'Tamil', nativeLabel: 'தமிழ்', promptName: 'natural, respectful Tamil (Tamil script)' },
  'te-IN': { label: 'Telugu', nativeLabel: 'తెలుగు', promptName: 'natural, respectful Telugu (Telugu script)' },
  'kn-IN': { label: 'Kannada', nativeLabel: 'ಕನ್ನಡ', promptName: 'natural, respectful Kannada (Kannada script)' },
};

const BRIEF_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    headline: { type: Type.STRING, description: 'Concise reassuring headline (under 12 words).' },
    summary_paragraphs: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2 brief, clear paragraphs (2 sentences each) explaining bill, approved amount, and audited overcharges.',
    },
    hospital_desk_talking_points: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2-3 crisp, polite talking points for the hospital billing desk.',
    },
    tpa_desk_talking_points: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '2-3 crisp talking points for the TPA / insurer grievance desk.',
    },
    spoken_script: {
      type: Type.STRING,
      description: 'A tight 60-80 word calm, natural spoken audio script suitable for quick 30-second voice playback at a billing desk.',
    },
  },
  required: [
    'headline',
    'summary_paragraphs',
    'hospital_desk_talking_points',
    'tpa_desk_talking_points',
    'spoken_script',
  ],
};

/**
 * Generates a stateless vernacular explanation grounded strictly in confirmed audit
 * facts, followed by a `gemini-decision-1` output compliance check.
 */
export async function generateVernacularBrief(params: {
  confirmedBundle: ExtractedClaimBundle;
  auditReport: AuditReport;
  language: SupportedLanguage;
}): Promise<{ brief: VernacularBriefResult; logs: GenAiLogEntry[] }> {
  const { confirmedBundle, auditReport, language } = params;
  const langMeta = LANGUAGE_METADATA[language] ?? LANGUAGE_METADATA['en-IN'];
  const v1Client = getV1Client();

  const verifiedFactsSummary = JSON.stringify({
    hospital_name: confirmedBundle.hospital_name,
    insurer_name: confirmedBundle.policy.insurer_name,
    total_billed: formatInr(auditReport.summary.total_billed_inr),
    tpa_approved: formatInr(auditReport.summary.tpa_approved_inr),
    out_of_pocket_gap: formatInr(auditReport.summary.out_of_pocket_gap_inr),
    hospital_challenge_total: formatInr(auditReport.summary.hospital_challenge_inr),
    tpa_challenge_total: formatInr(auditReport.summary.tpa_challenge_inr),
    total_recoverable_flagged: formatInr(auditReport.summary.total_recoverable_inr),
    hospital_findings: auditReport.hospital_findings.map((f) => ({
      item: f.item_description,
      amount: formatInr(f.hospital_recoverable_inr),
      circular: f.circular_ref,
    })),
    tpa_findings: auditReport.tpa_findings.map((f) => ({
      item: f.item_description,
      amount: formatInr(f.tpa_recoverable_inr),
      circular: f.circular_ref,
    })),
  });

  const cacheKey = crypto
    .createHash('sha256')
    .update(`${language}:${verifiedFactsSummary}`)
    .digest('hex');

  const cachedBrief = BRIEF_CACHE.get(cacheKey);
  if (cachedBrief) {
    return {
      brief: cachedBrief,
      logs: [
        buildGenAiLog({
          feature: 'vernacularBrief.generateVernacularBrief',
          model: MODEL_IDS.fast_workhorse,
          apiVersion: 'v1',
          config: { language, thinkingLevel: 'MEDIUM', stateless: true, cacheHit: true },
          summary: `served cached ${language} brief`,
          latencyMs: 1,
        }),
      ],
    };
  }

  const startedAt = Date.now();

  const response = await withExponentialBackoff(() =>
    v1Client.models.generateContent({
      model: MODEL_IDS.fast_workhorse,
      contents:
        `Write a crisp, calm family action brief and 60-80 word spoken voice script in ${langMeta.promptName}.\n\n` +
        `Verified Audit Facts (human-confirmed):\n${verifiedFactsSummary}`,
      config: {
        systemInstruction:
          'You are a calm Indian healthcare billing explainer. Keep responses concise and scannable for a family at a billing desk. ' +
          'STRICT RULES: Use ONLY the exact rupee figures and IRDAI circular numbers from Verified Audit Facts. ' +
          'NEVER fabricate sections, guarantee payouts, or give medical advice. Remind families to confirm clinical/discharge changes with their doctor or pharmacist.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: BRIEF_SCHEMA,
      },
    })
  );

  const latencyMs = Date.now() - startedAt;
  const rawText = (response.text || '').trim();
  if (!rawText) {
    throw new ApiRouteError(502, 'Gemini 4 Hydrogen returned an empty brief.');
  }

  let parsed: {
    headline: string;
    summary_paragraphs: string[];
    hospital_desk_talking_points: string[];
    tpa_desk_talking_points: string[];
    spoken_script: string;
  };
  try {
    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    parsed = JSON.parse(cleaned);
  } catch {
    throw new ApiRouteError(502, 'Failed to parse JSON brief from Gemini 4 Hydrogen.');
  }

  const briefLog = buildGenAiLog({
    feature: 'vernacularBrief.generateVernacularBrief',
    model: MODEL_IDS.fast_workhorse,
    apiVersion: 'v1',
    config: { language, thinkingLevel: 'MEDIUM', stateless: true },
    summary: `generated ${language} brief (${parsed.spoken_script.length} chars script)`,
    latencyMs,
  });

  const combinedDraft = [
    parsed.headline,
    ...parsed.summary_paragraphs,
    ...parsed.hospital_desk_talking_points,
    ...parsed.tpa_desk_talking_points,
    parsed.spoken_script,
  ].join('\n');

  const complianceCheck = await checkOutputCompliance(combinedDraft, verifiedFactsSummary);

  const finalBrief: VernacularBriefResult = {
    language,
    language_label: `${langMeta.label} (${langMeta.nativeLabel})`,
    headline: parsed.headline,
    summary_paragraphs: parsed.summary_paragraphs,
    hospital_desk_talking_points: parsed.hospital_desk_talking_points,
    tpa_desk_talking_points: parsed.tpa_desk_talking_points,
    spoken_script: parsed.spoken_script,
    compliance: complianceCheck.result,
  };

  if (BRIEF_CACHE.size >= MAX_BRIEF_CACHE) {
    const oldest = BRIEF_CACHE.keys().next().value;
    if (oldest) BRIEF_CACHE.delete(oldest);
  }
  BRIEF_CACHE.set(cacheKey, finalBrief);

  return {
    brief: finalBrief,
    logs: [briefLog, complianceCheck.log],
  };
}
