/**
 * Cross-Document Structured Claim Extraction (`gemini-4-neon`, v1 Client).
 *
 * Reads the full health insurance policy PDF, itemized hospital bill, and TPA
 * settlement letter together inside Gemini 4 Neon's 1M context window.
 *
 * Strict Gemini 4 API Compliance:
 *  - Uses `MODEL_IDS.frontier_fast` (`gemini-4-neon`) via stable `v1` client.
 *  - Sets `thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM }` for fast,
 *    high-accuracy structured extraction without excessive thinking latency.
 *  - NEVER passes `temperature`, `topP`, `topK`, `thinkingBudget`, or `MINIMAL`.
 */

import crypto from 'node:crypto';
import { ThinkingLevel, Type } from '@google/genai';
import { MODEL_IDS } from '../../src/config/models.ts';
import type {
  BillCategory,
  DeductionType,
  ExtractedClaimBundle,
  GenAiLogEntry,
} from '../../src/types/claim.ts';
import {
  ApiRouteError,
  buildGenAiLog,
  getV1Client,
  withExponentialBackoff,
} from '../config/genaiClients.ts';

const EXTRACTION_CACHE = new Map<string, ExtractedClaimBundle>();
const IN_FLIGHT_EXTRACTIONS = new Map<
  string,
  Promise<{ bundle: ExtractedClaimBundle; log: GenAiLogEntry }>
>();
const MAX_EXTRACTION_CACHE = 12;

export interface ExtractionDocInput {
  filename: string;
  mime_type: string;
  base64_data: string;
  doc_type?: string;
}

const VALID_CATEGORIES: BillCategory[] = [
  'room_rent',
  'icu',
  'surgeon_anesthetist_fee',
  'doctor_consultation',
  'ot_procedure_fee',
  'pharmacy_medicines',
  'medical_implants',
  'diagnostics_labs',
  'fixed_package',
  'consumables_list1',
  'subsumed_room_list2',
  'subsumed_procedure_list3',
  'subsumed_treatment_list4',
  'other',
];

const VALID_DEDUCTION_TYPES: DeductionType[] = [
  'none',
  'proportionate_deduction',
  'non_payable_list1',
  'non_payable_subsumed',
  'sublimit_cap',
  'copay_or_deductible',
  'other',
];

const CLAIM_BUNDLE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    patient_name: { type: Type.STRING, description: 'Patient name as printed on bill or settlement.' },
    claim_number: { type: Type.STRING, description: 'TPA or insurer claim reference number.' },
    hospital_name: { type: Type.STRING, description: 'Full hospital name.' },
    admission_dates: { type: Type.STRING, description: 'Admission to discharge date range.' },
    actual_room_rent_per_day_inr: {
      type: Type.NUMBER,
      description: 'Actual daily room tariff billed by the hospital in INR.',
    },
    room_days: { type: Type.INTEGER, description: 'Total number of room stay days.' },
    total_billed_inr: { type: Type.NUMBER, description: 'Total hospital bill grand total in INR.' },
    tpa_approved_inr: { type: Type.NUMBER, description: 'Final amount approved by TPA/insurer in INR.' },
    tpa_stated_copay_inr: {
      type: Type.NUMBER,
      nullable: true,
      description: 'Explicit rupee co-payment deducted on TPA settlement letter, if stated, else null.',
    },
    policy: {
      type: Type.OBJECT,
      properties: {
        insurer_name: { type: Type.STRING },
        policy_name: { type: Type.STRING },
        policy_number: { type: Type.STRING },
        sum_insured_inr: { type: Type.NUMBER },
        room_rent_limit_per_day_inr: {
          type: Type.NUMBER,
          nullable: true,
          description: 'Explicit daily room rent cap in INR (compute if stated as % of sum insured), or null if capped only by room category.',
        },
        room_rent_clause_quote: {
          type: Type.STRING,
          description: 'Verbatim room rent clause quote including exact clause and page number from the policy PDF.',
        },
        has_consumables_rider: {
          type: Type.BOOLEAN,
          description: 'True if policy has an active Consumables / Non-Medical Cover rider for IRDAI List I items.',
        },
        consumables_clause_quote: {
          type: Type.STRING,
          description: 'Verbatim quote + page number from policy PDF covering consumables/non-medical items.',
        },
        copay_percent: { type: Type.NUMBER, description: 'Co-payment percentage (0 if none).' },
        copay_clause_quote: { type: Type.STRING, description: 'Verbatim co-pay clause quote + page number.' },
        deductible_inr: { type: Type.NUMBER, description: 'Policy deductible in INR (0 if none).' },
        needs_confirmation: {
          type: Type.BOOLEAN,
          description: 'True if any policy clause is ambiguous or room limit is category-based without a rupee figure.',
        },
      },
      required: [
        'insurer_name',
        'sum_insured_inr',
        'room_rent_limit_per_day_inr',
        'room_rent_clause_quote',
        'has_consumables_rider',
        'consumables_clause_quote',
        'copay_percent',
        'deductible_inr',
        'needs_confirmation',
      ],
    },
    line_items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          item_id: { type: Type.STRING, description: 'Sequential ID like LI-01, LI-02.' },
          page_number: { type: Type.INTEGER, description: 'Source bill page number.' },
          service_date: {
            type: Type.STRING,
            nullable: true,
            description: 'ISO date YYYY-MM-DD of service/billing if shown, else null.',
          },
          description: { type: Type.STRING, description: 'Exact line item description from bill.' },
          category: {
            type: Type.STRING,
            enum: VALID_CATEGORIES,
            description: 'Strict IRDAI Annexure I / billing category.',
          },
          quantity: { type: Type.NUMBER },
          unit_price_inr: { type: Type.NUMBER },
          billed_amount_inr: { type: Type.NUMBER },
          tpa_deducted_inr: { type: Type.NUMBER },
          tpa_deduction_type: {
            type: Type.STRING,
            enum: VALID_DEDUCTION_TYPES,
            description: 'Structured classification of why the TPA deducted this line item.',
          },
          tpa_deduction_reason: {
            type: Type.STRING,
            description: 'Short exact reason printed on TPA settlement sheet (empty if no deduction).',
          },
          needs_confirmation: {
            type: Type.BOOLEAN,
            description: 'True if scan is faded, handwritten, or category/deduction mapping is ambiguous.',
          },
        },
        required: [
          'item_id',
          'page_number',
          'service_date',
          'description',
          'category',
          'quantity',
          'unit_price_inr',
          'billed_amount_inr',
          'tpa_deducted_inr',
          'tpa_deduction_type',
          'tpa_deduction_reason',
          'needs_confirmation',
        ],
      },
    },
  },
  required: [
    'hospital_name',
    'actual_room_rent_per_day_inr',
    'room_days',
    'total_billed_inr',
    'tpa_approved_inr',
    'policy',
    'line_items',
  ],
};

/**
 * Reads all uploaded claim documents simultaneously in Gemini 4 Neon (v1) and returns
 * a validated ExtractedClaimBundle ready for deterministic IRDAI auditing.
 */
export async function extractClaimBundle(
  docs: ExtractionDocInput[]
): Promise<{ bundle: ExtractedClaimBundle; log: GenAiLogEntry }> {
  if (docs.length === 0) {
    throw new ApiRouteError(400, 'Please upload at least one legible claim document to extract.');
  }

  const hash = crypto.createHash('sha256');
  for (const d of docs) {
    hash.update(d.filename).update(':').update(d.mime_type).update(':').update(d.base64_data).update('|');
  }
  const cacheKey = hash.digest('hex');

  const cachedBundle = EXTRACTION_CACHE.get(cacheKey);
  if (cachedBundle) {
    return {
      bundle: structuredClone(cachedBundle),
      log: buildGenAiLog({
        feature: 'docExtractor.extractClaimBundle',
        model: MODEL_IDS.frontier_fast,
        apiVersion: 'v1',
        config: {
          thinkingLevel: 'MEDIUM',
          document_count: docs.length,
          cacheHit: true,
        },
        summary: `served cached extraction (${cachedBundle.line_items.length} line items)`,
        latencyMs: 1,
      }),
    };
  }

  const existingInFlight = IN_FLIGHT_EXTRACTIONS.get(cacheKey);
  if (existingInFlight) {
    const shared = await existingInFlight;
    return {
      bundle: structuredClone(shared.bundle),
      log: shared.log,
    };
  }

  const runExtraction = async (): Promise<{
    bundle: ExtractedClaimBundle;
    log: GenAiLogEntry;
  }> => {
    const v1Client = getV1Client();
    const startedAt = Date.now();

  const parts = docs.flatMap((doc) => [
    {
      text: `\n--- DOC: ${doc.filename} (${doc.doc_type ?? 'unknown'}) ---\n`,
    },
    {
      inlineData: {
        mimeType: doc.mime_type || 'application/pdf',
        data: doc.base64_data,
      },
    },
  ]);

  parts.push({
    text: [
      '\nExtract Indian health insurance claim data accurately across all provided documents.',
      '1. Extract policy terms with concise verbatim clause quotes + exact policy page numbers.',
      '2. Extract every bill line item (service_date YYYY-MM-DD, quantity, unit_price_inr, billed_amount_inr) and map matching TPA deductions.',
      '3. Classify IRDAI categories strictly: subsumed_room_list2 (admission kit/file/hygiene), subsumed_procedure_list3 (blades/cotton/gauze/bandages), subsumed_treatment_list4 (registration/MRD/admin), consumables_list1 (gloves/PPE/syringes), icu, pharmacy_medicines, medical_implants, diagnostics_labs, fixed_package.',
      '4. Classify tpa_deduction_type accurately and preserve exact printed INR numbers without adjusting math.',
    ].join('\n'),
  });

  const response = await withExponentialBackoff(() =>
    v1Client.models.generateContent({
      model: MODEL_IDS.frontier_fast,
      contents: { parts },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: CLAIM_BUNDLE_SCHEMA,
      },
    })
  );

  const latencyMs = Date.now() - startedAt;
  const rawJson = (response.text || '').trim();
  if (!rawJson) {
    throw new ApiRouteError(502, 'Gemini 4 Neon returned an empty extraction response.');
  }

  let parsed: ExtractedClaimBundle;
  try {
    const cleaned = rawJson
      .replace(/^```json\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    parsed = JSON.parse(cleaned) as ExtractedClaimBundle;
  } catch {
    throw new ApiRouteError(502, 'Failed to parse structured JSON returned by Gemini 4 Neon.');
  }

  const bundle: ExtractedClaimBundle = {
    patient_name: parsed.patient_name || 'Policyholder',
    claim_number: parsed.claim_number || 'Pending Reference',
    hospital_name: parsed.hospital_name || 'Hospital Bill',
    admission_dates: parsed.admission_dates || '',
    actual_room_rent_per_day_inr: Number(parsed.actual_room_rent_per_day_inr) || 0,
    room_days: Number(parsed.room_days) || 1,
    total_billed_inr: Number(parsed.total_billed_inr) || 0,
    tpa_approved_inr: Number(parsed.tpa_approved_inr) || 0,
    tpa_stated_copay_inr:
      parsed.tpa_stated_copay_inr === null || parsed.tpa_stated_copay_inr === undefined
        ? null
        : Number(parsed.tpa_stated_copay_inr),
    policy: {
      insurer_name: parsed.policy?.insurer_name || 'Health Insurer',
      policy_name: parsed.policy?.policy_name || 'Health Insurance Policy',
      policy_number: parsed.policy?.policy_number || '',
      sum_insured_inr: Number(parsed.policy?.sum_insured_inr) || 0,
      room_rent_limit_per_day_inr:
        parsed.policy?.room_rent_limit_per_day_inr === null ||
        parsed.policy?.room_rent_limit_per_day_inr === undefined
          ? null
          : Number(parsed.policy.room_rent_limit_per_day_inr),
      room_rent_clause_quote:
        parsed.policy?.room_rent_clause_quote || 'Room rent clause not explicitly located.',
      has_consumables_rider: Boolean(parsed.policy?.has_consumables_rider),
      consumables_clause_quote:
        parsed.policy?.consumables_clause_quote || 'No consumables rider quote located.',
      copay_percent: Number(parsed.policy?.copay_percent) || 0,
      copay_clause_quote: parsed.policy?.copay_clause_quote || '',
      deductible_inr: Number(parsed.policy?.deductible_inr) || 0,
      needs_confirmation: Boolean(parsed.policy?.needs_confirmation),
    },
    line_items: Array.isArray(parsed.line_items)
      ? parsed.line_items.map((item, idx) => ({
          item_id: item.item_id || `LI-${String(idx + 1).padStart(2, '0')}`,
          page_number: Number(item.page_number) || 1,
          service_date: item.service_date || null,
          description: item.description || `Line Item ${idx + 1}`,
          category: VALID_CATEGORIES.includes(item.category) ? item.category : 'other',
          quantity: Number(item.quantity) || 1,
          unit_price_inr: Number(item.unit_price_inr) || Number(item.billed_amount_inr) || 0,
          billed_amount_inr: Number(item.billed_amount_inr) || 0,
          tpa_deducted_inr: Number(item.tpa_deducted_inr) || 0,
          tpa_deduction_type: VALID_DEDUCTION_TYPES.includes(item.tpa_deduction_type)
            ? item.tpa_deduction_type
            : 'none',
          tpa_deduction_reason: item.tpa_deduction_reason || '',
          needs_confirmation: Boolean(item.needs_confirmation),
        }))
      : [],
  };

  if (EXTRACTION_CACHE.size >= MAX_EXTRACTION_CACHE) {
    const oldest = EXTRACTION_CACHE.keys().next().value;
    if (oldest) EXTRACTION_CACHE.delete(oldest);
  }
  EXTRACTION_CACHE.set(cacheKey, structuredClone(bundle));

    const log = buildGenAiLog({
      feature: 'docExtractor.extractClaimBundle',
      model: MODEL_IDS.frontier_fast,
      apiVersion: 'v1',
      config: {
        thinkingLevel: 'MEDIUM',
        document_count: docs.length,
        filenames: docs.map((d) => d.filename),
        cacheHit: false,
      },
      summary: `extracted ${bundle.line_items.length} line items | billed=₹${bundle.total_billed_inr} approved=₹${bundle.tpa_approved_inr}`,
      latencyMs,
    });

    return { bundle, log };
  };

  const promise = runExtraction().finally(() => {
    IN_FLIGHT_EXTRACTIONS.delete(cacheKey);
  });
  IN_FLIGHT_EXTRACTIONS.set(cacheKey, promise);
  const resolved = await promise;
  return { bundle: structuredClone(resolved.bundle), log: resolved.log };
}
