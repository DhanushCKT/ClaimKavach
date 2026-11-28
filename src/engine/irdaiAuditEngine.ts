/**
 * Deterministic IRDAI Health Insurance Claim Audit Engine (<5ms).
 *
 * Runs purely deterministic financial arithmetic and published IRDAI rules
 * (Circulars IRDAI/HLT/REG/CIR/76/09/2019 & IRDAI/HLT/REG/CIR/151/06/2020)
 * on every extraction and instantaneously on every human edit in Screen 2.
 * Never depends on an LLM for rupee calculations.
 */

import {
  PROPORTIONATE_EXEMPT_CATEGORIES,
  SUBSUMED_HOSPITAL_CATEGORIES,
  SUBSUMED_LIST_METADATA,
} from '../data/irdaiAnnexureI.ts';
import type {
  AuditFinding,
  AuditReport,
  BillLineItem,
  ExtractedClaimBundle,
} from '../types/claim.ts';

/**
 * Formats a number in the standard Indian rupee numbering system (e.g. ₹2,85,000).
 */
export function formatInr(amount: number, showDecimals = false): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const rounded = showDecimals ? Number(safe.toFixed(2)) : Math.round(safe);
  const abs = Math.abs(rounded);
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(abs);
  return `${rounded < 0 ? '-' : ''}₹${formatted}`;
}

/**
 * Computes the IRDAI proportionate deduction ratio when actual room rent exceeds
 * the eligible daily room rent cap. Guards safely against null/zero values.
 *
 * Formula: 1 - (Eligible Room Rent Limit / Actual Room Rent Paid)
 */
export function computeProportionateRatio(
  eligibleRoomLimitInr: number | null,
  actualRoomRentInr: number
): number {
  if (
    eligibleRoomLimitInr === null ||
    !Number.isFinite(eligibleRoomLimitInr) ||
    eligibleRoomLimitInr <= 0 ||
    !Number.isFinite(actualRoomRentInr) ||
    actualRoomRentInr <= 0
  ) {
    return 0;
  }
  if (actualRoomRentInr <= eligibleRoomLimitInr) {
    return 0;
  }
  return Math.max(0, Math.min(1, 1 - eligibleRoomLimitInr / actualRoomRentInr));
}

/**
 * Normalizes a bill line item description for same-day duplicate detection.
 */
function normalizeDescription(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Runs all 5 deterministic IRDAI audit rules over an ExtractedClaimBundle
 * and returns itemized Hospital Challenge vs TPA Challenge findings + summary.
 */
export function runDeterministicIrdaiAudit(bundle: ExtractedClaimBundle): AuditReport {
  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const findings: AuditFinding[] = [];
  let findingCounter = 1;
  const nextId = () => `AUD-${String(findingCounter++).padStart(2, '0')}`;

  const lineItems: BillLineItem[] = Array.isArray(bundle.line_items) ? bundle.line_items : [];
  const policy = bundle.policy;

  const eligibleRoomLimit = policy.room_rent_limit_per_day_inr;
  const roomCapMissing = eligibleRoomLimit === null || eligibleRoomLimit <= 0;
  const proportionateRatio = computeProportionateRatio(
    eligibleRoomLimit,
    bundle.actual_room_rent_per_day_inr
  );

  // Track same-day pharmacy/diagnostic items for duplicate detection (Rule 1b).
  const seenSameDayItems = new Map<string, BillLineItem>();
  const duplicateCheckCategories = new Set([
    'pharmacy_medicines',
    'diagnostics_labs',
    'medical_implants',
    'consumables_list1',
  ]);

  let computedLineSum = 0;
  let totalLineDeductions = 0;

  for (const item of lineItems) {
    const qty = Number.isFinite(item.quantity) ? item.quantity : 1;
    const unitPrice = Number.isFinite(item.unit_price_inr) ? item.unit_price_inr : 0;
    const billed = Number.isFinite(item.billed_amount_inr) ? item.billed_amount_inr : 0;
    const tpaDeducted = Number.isFinite(item.tpa_deducted_inr) ? item.tpa_deducted_inr : 0;

    computedLineSum += billed;
    totalLineDeductions += tpaDeducted;

    // ------------------------------------------------------------------
    // RULE 1A: Line-Item Arithmetic Check (qty * unit_price != billed)
    // ------------------------------------------------------------------
    const expectedBilled = Math.round(qty * unitPrice * 100) / 100;
    const arithmeticDiff = Math.round((billed - expectedBilled) * 100) / 100;
    if (qty > 0 && unitPrice > 0 && Math.abs(arithmeticDiff) >= 1) {
      const overcharge = arithmeticDiff > 0 ? arithmeticDiff : 0;
      findings.push({
        finding_id: nextId(),
        rule_id: 'rule_1_arithmetic_mismatch',
        rule_label: 'Rule 1 — Arithmetic Billing Discrepancy',
        target: 'hospital',
        severity: overcharge > 0 ? 'high' : 'medium',
        item_id: item.item_id,
        item_description: item.description,
        page_number: item.page_number,
        service_date: item.service_date,
        recoverable_inr: overcharge,
        hospital_recoverable_inr: overcharge,
        tpa_recoverable_inr: 0,
        circular_ref: 'Standard Billing Verification',
        clause_basis: `Expected ${qty} × ${formatInr(unitPrice)} = ${formatInr(expectedBilled)}, billed ${formatInr(billed)}`,
        explanation:
          overcharge > 0
            ? `Hospital billed ${formatInr(billed)} instead of ${formatInr(expectedBilled)} (${qty} × ${formatInr(unitPrice)}), creating an arithmetic overcharge of ${formatInr(overcharge)}.`
            : `Line total (${formatInr(billed)}) differs from ${qty} × ${formatInr(unitPrice)} (${formatInr(expectedBilled)}). Verify invoice printout.`,
        action_instruction:
          'Ask the hospital billing desk to correct the line-item multiplication and re-issue a revised itemized invoice.',
      });
    }

    // ------------------------------------------------------------------
    // RULE 1B: Same-Day Duplicate Pharmacy / Diagnostic Line Items
    // ------------------------------------------------------------------
    if (duplicateCheckCategories.has(item.category) && item.service_date) {
      const normalizedKey = `${item.service_date}::${item.category}::${normalizeDescription(item.description)}::${Math.round(billed)}`;
      const prior = seenSameDayItems.get(normalizedKey);
      if (prior) {
        findings.push({
          finding_id: nextId(),
          rule_id: 'rule_1_duplicate_charge',
          rule_label: 'Rule 1 — Same-Day Duplicate Billing',
          target: 'hospital',
          severity: 'high',
          item_id: item.item_id,
          item_description: item.description,
          page_number: item.page_number,
          service_date: item.service_date,
          recoverable_inr: billed,
          hospital_recoverable_inr: billed,
          tpa_recoverable_inr: 0,
          circular_ref: 'Standard Billing Verification',
          clause_basis: `Duplicate of ${prior.item_id} on ${item.service_date} for identical amount ${formatInr(billed)}`,
          explanation: `"${item.description}" was billed twice on ${item.service_date} for ${formatInr(billed)} (first listed as ${prior.item_id}).`,
          action_instruction:
            'Request the hospital billing desk to verify dispensing/lab logs and remove the duplicate entry.',
        });
      } else {
        seenSameDayItems.set(normalizedKey, item);
      }
    }

    // ------------------------------------------------------------------
    // RULE 2: IRDAI Annexure I Subsumed Hospital Items (Lists II, III, IV)
    // ------------------------------------------------------------------
    if (SUBSUMED_HOSPITAL_CATEGORIES.has(item.category) && billed > 0) {
      const meta =
        SUBSUMED_LIST_METADATA[
          item.category as 'subsumed_room_list2' | 'subsumed_procedure_list3' | 'subsumed_treatment_list4'
        ];
      const tpaMisclassifiedAsList1 =
        tpaDeducted > 0 && item.tpa_deduction_type === 'non_payable_list1';
      const recoverableAmount = tpaDeducted > 0 ? Math.min(billed, tpaDeducted) : billed;

      findings.push({
        finding_id: nextId(),
        rule_id: 'rule_2_subsumed_hospital_item',
        rule_label: `Rule 2 — Unbundled IRDAI ${meta.listName} Charge`,
        target: tpaMisclassifiedAsList1 ? 'both' : 'hospital',
        severity: 'high',
        item_id: item.item_id,
        item_description: item.description,
        page_number: item.page_number,
        service_date: item.service_date,
        recoverable_inr: recoverableAmount,
        hospital_recoverable_inr: recoverableAmount,
        tpa_recoverable_inr: 0,
        circular_ref: `${meta.circular} (${meta.listName})`,
        clause_basis: `Must be subsumed into ${meta.subsumedInto} per PPN / IRDAI Standardization Guidelines`,
        explanation: tpaMisclassifiedAsList1
          ? `"${item.description}" (${formatInr(recoverableAmount)}) belongs to ${meta.listName} and must be absorbed into ${meta.subsumedInto}—not billed separately by the hospital or misclassified as a List I non-payable by the TPA.`
          : `"${item.description}" (${formatInr(recoverableAmount)}) falls under ${meta.listName} and should be absorbed into ${meta.subsumedInto} rather than unbundled as a separate out-of-pocket charge.`,
        action_instruction:
          `Politely request an Unbundled Billing Review at the hospital desk citing PPN norms and ${meta.circular} (${meta.listName}).`,
      });
    }

    // ------------------------------------------------------------------
    // RULE 3: Missed Consumables Rider (IRDAI List I)
    // ------------------------------------------------------------------
    if (
      item.category === 'consumables_list1' &&
      policy.has_consumables_rider &&
      tpaDeducted > 0 &&
      (item.tpa_deduction_type === 'non_payable_list1' ||
        item.tpa_deduction_type === 'non_payable_subsumed' ||
        item.tpa_deduction_type === 'other')
    ) {
      findings.push({
        finding_id: nextId(),
        rule_id: 'rule_3_missed_consumables_rider',
        rule_label: 'Rule 3 — Wrongful Deduction Despite Active Consumables Rider',
        target: 'tpa',
        severity: 'high',
        item_id: item.item_id,
        item_description: item.description,
        page_number: item.page_number,
        service_date: item.service_date,
        recoverable_inr: tpaDeducted,
        hospital_recoverable_inr: 0,
        tpa_recoverable_inr: tpaDeducted,
        circular_ref: 'IRDAI/HLT/REG/CIR/76/09/2019 (Annexure I — List I)',
        clause_basis: policy.consumables_clause_quote || 'Active Consumables / Non-Medical Rider in Policy Schedule',
        explanation: `Your policy includes an active Consumables Rider covering IRDAI List I items, yet the TPA deducted ${formatInr(tpaDeducted)} on "${item.description}".`,
        action_instruction:
          'Submit a TPA cashless/reimbursement re-assessment citing your policy Consumables Rider clause quote.',
      });
    }

    // ------------------------------------------------------------------
    // RULE 4: Illegal Proportionate Deduction Over-Reach on Protected Categories
    // ------------------------------------------------------------------
    const reasonIndicatesProportionate =
      item.tpa_deduction_type === 'proportionate_deduction' ||
      /proportion|prop\.?\s*cut|room\s*rent\s*diff|room\s*cat/i.test(item.tpa_deduction_reason || '');

    if (
      PROPORTIONATE_EXEMPT_CATEGORIES.has(item.category) &&
      tpaDeducted > 0 &&
      reasonIndicatesProportionate
    ) {
      const ratioPct = Math.round(proportionateRatio * 1000) / 10;
      const ratioNote =
        proportionateRatio > 0
          ? `Applying the ${ratioPct}% room-rent proportionate ratio (Eligible ${formatInr(eligibleRoomLimit ?? 0)}/day vs Actual ${formatInr(bundle.actual_room_rent_per_day_inr)}/day) to this exempt category is prohibited.`
          : 'Proportionate room-rent deductions are strictly prohibited on this exempt category.';

      findings.push({
        finding_id: nextId(),
        rule_id: 'rule_4_illegal_proportionate_cut',
        rule_label: 'Rule 4 — Prohibited Proportionate Deduction on Exempt Category',
        target: 'tpa',
        severity: 'high',
        item_id: item.item_id,
        item_description: item.description,
        page_number: item.page_number,
        service_date: item.service_date,
        recoverable_inr: tpaDeducted,
        hospital_recoverable_inr: 0,
        tpa_recoverable_inr: tpaDeducted,
        circular_ref: 'IRDAI/HLT/REG/CIR/151/06/2020 (Clauses 4 & 7)',
        clause_basis:
          policy.room_rent_clause_quote ||
          'IRDAI 2020 Norms bar proportionate cuts on ICU, Pharmacy, Implants, Diagnostics & Fixed Packages',
        explanation: `TPA deducted ${formatInr(tpaDeducted)} from "${item.description}" as a proportionate deduction. ${ratioNote}`,
        action_instruction:
          'Dispute this deduction with the TPA / Insurer Grievance Desk citing IRDAI Circular IRDAI/HLT/REG/CIR/151/06/2020 Clauses 4 & 7.',
      });
    }
  }

  // ------------------------------------------------------------------
  // RULE 1C: Grand Total / Subtotal Discrepancy
  // ------------------------------------------------------------------
  const subtotalDiscrepancy = Math.round((bundle.total_billed_inr - computedLineSum) * 100) / 100;
  if (lineItems.length > 0 && Math.abs(subtotalDiscrepancy) >= 1) {
    const overbilled = subtotalDiscrepancy > 0 ? subtotalDiscrepancy : 0;
    findings.push({
      finding_id: nextId(),
      rule_id: 'rule_1_arithmetic_mismatch',
      rule_label: 'Rule 1 — Bill Grand Total vs Line-Item Sum Mismatch',
      target: 'hospital',
      severity: overbilled > 0 ? 'high' : 'medium',
      item_id: null,
      item_description: 'Invoice Grand Total Reconciliation',
      page_number: null,
      service_date: null,
      recoverable_inr: overbilled,
      hospital_recoverable_inr: overbilled,
      tpa_recoverable_inr: 0,
      circular_ref: 'Standard Billing Verification',
      clause_basis: `Sum of itemized rows is ${formatInr(computedLineSum)} vs printed grand total ${formatInr(bundle.total_billed_inr)}`,
      explanation:
        overbilled > 0
          ? `The hospital grand total (${formatInr(bundle.total_billed_inr)}) exceeds the sum of itemized line items (${formatInr(computedLineSum)}) by ${formatInr(overbilled)}.`
          : `The sum of extracted line items (${formatInr(computedLineSum)}) exceeds the printed grand total (${formatInr(bundle.total_billed_inr)}) by ${formatInr(Math.abs(subtotalDiscrepancy))}. Check if a discount or line item needs confirmation.`,
      action_instruction:
        'Verify every page total with the hospital billing counter before final settlement.',
    });
  }

  // ------------------------------------------------------------------
  // RULE 5: Co-Pay Ordering Check
  // Co-pay must be computed AFTER valid non-payable & room-rent deductions,
  // NEVER on the gross bill total.
  // ------------------------------------------------------------------
  const outOfPocketGap = Math.max(0, Math.round((bundle.total_billed_inr - bundle.tpa_approved_inr) * 100) / 100);
  const netAdmissibleAfterLineDeductions = Math.max(0, bundle.total_billed_inr - totalLineDeductions);
  const copayRate = Math.max(0, Math.min(100, policy.copay_percent || 0)) / 100;
  const deductible = Math.max(0, policy.deductible_inr || 0);
  const expectedCopayAfterDeductions = Math.round(
    Math.max(0, netAdmissibleAfterLineDeductions - deductible) * copayRate
  );
  const impliedCopayAndDeductible = Math.max(0, Math.round(outOfPocketGap - totalLineDeductions));
  const actualCopayCharged =
    bundle.tpa_stated_copay_inr !== undefined && bundle.tpa_stated_copay_inr !== null
      ? bundle.tpa_stated_copay_inr
      : Math.max(0, impliedCopayAndDeductible - deductible);

  if (copayRate > 0) {
    const grossCopay = Math.round(bundle.total_billed_inr * copayRate);
    const copayOvercharge = Math.round(actualCopayCharged - expectedCopayAfterDeductions);

    // Flag if TPA charged co-pay significantly higher than co-pay on net admissible amount
    // (for example, computing co-pay on the gross bill before non-payable & room deductions).
    if (copayOvercharge >= 100) {
      const looksLikeGrossCopay = Math.abs(actualCopayCharged - grossCopay) <= Math.max(250, grossCopay * 0.03);
      findings.push({
        finding_id: nextId(),
        rule_id: 'rule_5_copay_ordering_error',
        rule_label: 'Rule 5 — Co-Pay Calculated Before Deductions',
        target: 'tpa',
        severity: 'high',
        item_id: null,
        item_description: `Policy Co-Pay (${policy.copay_percent}%) Calculation Order`,
        page_number: null,
        service_date: null,
        recoverable_inr: copayOvercharge,
        hospital_recoverable_inr: 0,
        tpa_recoverable_inr: copayOvercharge,
        circular_ref: 'IRDAI Standardization — Net Admissible Co-Pay Order',
        clause_basis:
          policy.copay_clause_quote ||
          `${policy.copay_percent}% co-pay applies on net admissible amount (${formatInr(netAdmissibleAfterLineDeductions)}), not gross bill (${formatInr(bundle.total_billed_inr)})`,
        explanation: looksLikeGrossCopay
          ? `TPA appears to have calculated the ${policy.copay_percent}% co-pay on the gross bill (${formatInr(actualCopayCharged)}) instead of the net admissible claim after deductions (${formatInr(expectedCopayAfterDeductions)}), overcharging by ${formatInr(copayOvercharge)}.`
          : `Implied co-pay (${formatInr(actualCopayCharged)}) exceeds the expected ${policy.copay_percent}% on net admissible charges (${formatInr(expectedCopayAfterDeductions)}) by ${formatInr(copayOvercharge)}.`,
        action_instruction:
          'Request the TPA settlement worksheet showing co-pay calculation strictly on the net admissible amount after non-payable and room-rent deductions.',
      });
    }
  }

  const hospitalFindings = findings.filter((f) => f.target === 'hospital' || f.target === 'both');
  const tpaFindings = findings.filter((f) => f.target === 'tpa' || f.target === 'both');

  const hospitalChallengeInr = Math.round(
    findings.reduce((sum, f) => sum + f.hospital_recoverable_inr, 0)
  );
  const tpaChallengeInr = Math.round(
    findings.reduce((sum, f) => sum + f.tpa_recoverable_inr, 0)
  );
  const totalRecoverableInr = hospitalChallengeInr + tpaChallengeInr;

  const itemsNeedingConfirmation =
    lineItems.filter((item) => item.needs_confirmation).length +
    (policy.needs_confirmation ? 1 : 0);

  const endTime = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    summary: {
      total_billed_inr: Math.round(bundle.total_billed_inr),
      computed_line_sum_inr: Math.round(computedLineSum),
      subtotal_discrepancy_inr: Math.round(subtotalDiscrepancy),
      tpa_approved_inr: Math.round(bundle.tpa_approved_inr),
      out_of_pocket_gap_inr: Math.round(outOfPocketGap),
      total_line_deductions_inr: Math.round(totalLineDeductions),
      implied_copay_and_deductible_inr: impliedCopayAndDeductible,
      expected_copay_after_deductions_inr: expectedCopayAfterDeductions,
      proportionate_deduction_ratio: Number(proportionateRatio.toFixed(4)),
      proportionate_deduction_percent: Number((proportionateRatio * 100).toFixed(1)),
      room_cap_missing: roomCapMissing,
      hospital_challenge_inr: hospitalChallengeInr,
      tpa_challenge_inr: tpaChallengeInr,
      total_recoverable_inr: totalRecoverableInr,
      items_needing_confirmation: itemsNeedingConfirmation,
      findings_count: findings.length,
      audit_latency_ms: Number(Math.max(0.1, endTime - startTime).toFixed(2)),
    },
    findings,
    hospital_findings: hospitalFindings,
    tpa_findings: tpaFindings,
  };
}
