/**
 * Shared TypeScript Schemas for ClaimKavach.
 *
 * Covers document triage, structured extraction (with service_date and
 * tpa_deduction_type), deterministic IRDAI audit outputs, vernacular family
 * briefs, output compliance checks, async sandbox dispute kits, and sanitized
 * GenAI telemetry logs.
 */

export type BillCategory =
  | 'room_rent'
  | 'icu'
  | 'surgeon_anesthetist_fee'
  | 'doctor_consultation'
  | 'ot_procedure_fee'
  | 'pharmacy_medicines'
  | 'medical_implants'
  | 'diagnostics_labs'
  | 'fixed_package'
  | 'consumables_list1'
  | 'subsumed_room_list2'
  | 'subsumed_procedure_list3'
  | 'subsumed_treatment_list4'
  | 'other';

export type DeductionType =
  | 'none'
  | 'proportionate_deduction'
  | 'non_payable_list1'
  | 'non_payable_subsumed'
  | 'sublimit_cap'
  | 'copay_or_deductible'
  | 'other';

export type DocumentRole =
  | 'insurance_policy_doc'
  | 'itemized_hospital_bill'
  | 'tpa_settlement_letter'
  | 'other';

export interface PolicyTerms {
  insurer_name: string;
  policy_name?: string;
  policy_number?: string;
  sum_insured_inr: number;
  /** Explicit daily cap in INR, or null if policy caps by room category (e.g. "Single Private A/C"). */
  room_rent_limit_per_day_inr: number | null;
  room_rent_clause_quote: string;
  has_consumables_rider: boolean;
  consumables_clause_quote: string;
  copay_percent: number;
  copay_clause_quote?: string;
  deductible_inr: number;
  needs_confirmation: boolean;
}

export interface BillLineItem {
  item_id: string;
  page_number: number;
  service_date: string | null;
  description: string;
  category: BillCategory;
  quantity: number;
  unit_price_inr: number;
  billed_amount_inr: number;
  tpa_deducted_inr: number;
  tpa_deduction_type: DeductionType;
  tpa_deduction_reason: string;
  needs_confirmation: boolean;
}

export interface ExtractedClaimBundle {
  patient_name?: string;
  claim_number?: string;
  hospital_name: string;
  admission_dates?: string;
  actual_room_rent_per_day_inr: number;
  room_days: number;
  total_billed_inr: number;
  tpa_approved_inr: number;
  /** Optional explicit co-pay rupee figure stated on the TPA settlement letter. */
  tpa_stated_copay_inr?: number | null;
  policy: PolicyTerms;
  line_items: BillLineItem[];
}

export type AuditRuleId =
  | 'rule_1_arithmetic_mismatch'
  | 'rule_1_duplicate_charge'
  | 'rule_2_subsumed_hospital_item'
  | 'rule_3_missed_consumables_rider'
  | 'rule_4_illegal_proportionate_cut'
  | 'rule_5_copay_ordering_error';

export type ChallengeTarget = 'hospital' | 'tpa' | 'both';

export interface AuditFinding {
  finding_id: string;
  rule_id: AuditRuleId;
  rule_label: string;
  target: ChallengeTarget;
  severity: 'high' | 'medium';
  item_id: string | null;
  item_description: string;
  page_number: number | null;
  service_date: string | null;
  recoverable_inr: number;
  hospital_recoverable_inr: number;
  tpa_recoverable_inr: number;
  circular_ref: string;
  clause_basis: string;
  explanation: string;
  action_instruction: string;
}

export interface AuditSummary {
  total_billed_inr: number;
  computed_line_sum_inr: number;
  subtotal_discrepancy_inr: number;
  tpa_approved_inr: number;
  out_of_pocket_gap_inr: number;
  total_line_deductions_inr: number;
  implied_copay_and_deductible_inr: number;
  expected_copay_after_deductions_inr: number;
  proportionate_deduction_ratio: number;
  proportionate_deduction_percent: number;
  room_cap_missing: boolean;
  hospital_challenge_inr: number;
  tpa_challenge_inr: number;
  total_recoverable_inr: number;
  items_needing_confirmation: number;
  findings_count: number;
  audit_latency_ms: number;
}

export interface AuditReport {
  summary: AuditSummary;
  findings: AuditFinding[];
  hospital_findings: AuditFinding[];
  tpa_findings: AuditFinding[];
}

export interface TriageFileResult {
  id: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  needs_retake: boolean;
  retake_reason: string | null;
  legibility_prob: number;
  doc_type: DocumentRole;
  doc_type_confidence: number;
  urgency_normalized: number;
  urgency_label: string;
  latency_ms: number;
}

export interface GenAiLogEntry {
  timestamp: string;
  feature: string;
  model: string;
  apiVersion: 'v1' | 'v1beta';
  config: Record<string, unknown>;
  summary: string;
  latencyMs: number;
}

export type SupportedLanguage =
  | 'en-IN'
  | 'hi-IN'
  | 'mr-IN'
  | 'ta-IN'
  | 'te-IN'
  | 'kn-IN';

export interface ComplianceCheckResult {
  passed: boolean;
  grounded_prob: number;
  safe_tone_prob: number;
}

export interface VernacularBriefResult {
  language: SupportedLanguage;
  language_label: string;
  headline: string;
  summary_paragraphs: string[];
  hospital_desk_talking_points: string[];
  tpa_desk_talking_points: string[];
  spoken_script: string;
  compliance: ComplianceCheckResult;
}

export interface SandboxStepProof {
  index: number;
  type: string;
  title: string;
  detail: string;
}

export interface DisputeKitStatus {
  interaction_id: string;
  status: 'in_progress' | 'completed' | 'failed' | 'incomplete' | string;
  steps: SandboxStepProof[];
  full_output: string;
  hospital_email_subject?: string;
  hospital_email_body?: string;
  tpa_email_subject?: string;
  tpa_email_body?: string;
  verification_log?: string;
  error?: string;
}

export interface UploadedDocPayload {
  id: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  base64_data: string;
  preview_url?: string;
  triage?: TriageFileResult;
}

export type ChatRole = 'user' | 'model';
export type ChatMode = 'fast' | 'deep';

export interface ChatMessage {
  id: string;
  role: ChatRole;
  text: string;
  timestamp: string;
  model?: string;
  latencyMs?: number;
}

export interface ChatClaimContext {
  hospital_name: string;
  insurer_name: string;
  claim_number?: string;
  is_confirmed: boolean;
  total_billed_inr: number;
  tpa_approved_inr: number;
  out_of_pocket_gap_inr: number;
  hospital_challenge_inr: number;
  tpa_challenge_inr: number;
  total_recoverable_inr: number;
  room_rent_limit_per_day_inr: number | null;
  actual_room_rent_per_day_inr: number;
  has_consumables_rider: boolean;
  copay_percent: number;
  room_rent_clause_quote?: string;
  consumables_clause_quote?: string;
  findings: Array<{
    target: ChallengeTarget;
    item_description: string;
    recoverable_inr: number;
    circular_ref: string;
    explanation: string;
  }>;
}

