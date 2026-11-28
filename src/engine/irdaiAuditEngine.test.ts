/**
 * Unit Tests for the Deterministic IRDAI Health Insurance Claim Audit Engine.
 *
 * Verifies all 5 IRDAI rules, edge cases (null room cap, live edits),
 * Indian rupee formatting, and Ananya's canonical ₹2,85,000 cardiac case
 * (yielding exact ₹9,200 hospital + ₹29,200 TPA = ₹38,400 recoverable savings).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeProportionateRatio,
  formatInr,
  runDeterministicIrdaiAudit,
} from './irdaiAuditEngine';
import type { ExtractedClaimBundle } from '../types/claim';

function buildAnanyaCanonicalBundle(): ExtractedClaimBundle {
  return {
    patient_name: 'Mr. Rajeshwar Rao',
    claim_number: 'CLM-2026-BLR-90482',
    hospital_name: 'Bengaluru Heart & Multi-Specialty Hospital',
    admission_dates: '12 Oct 2026 – 16 Oct 2026',
    actual_room_rent_per_day_inr: 7500,
    room_days: 4,
    total_billed_inr: 285000,
    tpa_approved_inr: 168000,
    policy: {
      insurer_name: 'KavachCare Health Insurance Ltd.',
      policy_name: 'Health Shield Gold',
      policy_number: 'KC-BLR-8841209',
      sum_insured_inr: 500000,
      room_rent_limit_per_day_inr: 5000,
      room_rent_clause_quote:
        'Clause 4.2 (Page 7): Room, boarding and nursing expenses are capped at 1% of Sum Insured per day (₹5,000/day).',
      has_consumables_rider: true,
      consumables_clause_quote:
        'Clause 8.1 (Page 14): Shield+ Non-Medical Cover Rider covers IRDAI Annexure I List I consumables up to Sum Insured.',
      copay_percent: 20,
      copay_clause_quote:
        'Clause 5.4 (Page 11): Mandatory 20% senior-citizen co-payment on net admissible claim amount after deductions.',
      deductible_inr: 0,
      needs_confirmation: false,
    },
    line_items: [
      {
        item_id: 'LI-01',
        page_number: 1,
        service_date: '2026-10-12',
        description: 'Deluxe Private Room Charges (4 days)',
        category: 'room_rent',
        quantity: 4,
        unit_price_inr: 7500,
        billed_amount_inr: 30000,
        tpa_deducted_inr: 10000,
        tpa_deduction_type: 'proportionate_deduction',
        tpa_deduction_reason: 'Room rent capped at ₹5,000/day',
        needs_confirmation: false,
      },
      {
        item_id: 'LI-02',
        page_number: 1,
        service_date: '2026-10-12',
        description: 'Cardiac ICU Stay & Monitoring (2 days)',
        category: 'icu',
        quantity: 2,
        unit_price_inr: 18000,
        billed_amount_inr: 36000,
        tpa_deducted_inr: 12000,
        tpa_deduction_type: 'proportionate_deduction',
        tpa_deduction_reason: '33.3% proportionate deduction per room category',
        needs_confirmation: false,
      },
      {
        item_id: 'LI-03',
        page_number: 1,
        service_date: '2026-10-13',
        description: 'Interventional Cardiologist & Surgeon Fee',
        category: 'surgeon_anesthetist_fee',
        quantity: 1,
        unit_price_inr: 48000,
        billed_amount_inr: 48000,
        tpa_deducted_inr: 16000,
        tpa_deduction_type: 'proportionate_deduction',
        tpa_deduction_reason: '33.3% proportionate deduction per room category',
        needs_confirmation: false,
      },
      {
        item_id: 'LI-04',
        page_number: 1,
        service_date: '2026-10-13',
        description: 'Cath Lab OT & Procedure Charges',
        category: 'ot_procedure_fee',
        quantity: 1,
        unit_price_inr: 31800,
        billed_amount_inr: 31800,
        tpa_deducted_inr: 10600,
        tpa_deduction_type: 'proportionate_deduction',
        tpa_deduction_reason: '33.3% proportionate deduction per room category',
        needs_confirmation: false,
      },
      {
        item_id: 'LI-05',
        page_number: 2,
        service_date: '2026-10-13',
        description: 'Drug-Eluting Coronary Stent (DES Implant)',
        category: 'medical_implants',
        quantity: 1,
        unit_price_inr: 33000,
        billed_amount_inr: 33000,
        tpa_deducted_inr: 11000,
        tpa_deduction_type: 'proportionate_deduction',
        tpa_deduction_reason: '33.3% proportionate cut applied',
        needs_confirmation: false,
      },
      {
        item_id: 'LI-06',
        page_number: 2,
        service_date: '2026-10-14',
        description: 'Cardiac Pharmacy & IV Medications',
        category: 'pharmacy_medicines',
        quantity: 1,
        unit_price_inr: 18600,
        billed_amount_inr: 18600,
        tpa_deducted_inr: 6200,
        tpa_deduction_type: 'proportionate_deduction',
        tpa_deduction_reason: '33.3% proportionate deduction',
        needs_confirmation: true,
      },
      {
        item_id: 'LI-07',
        page_number: 2,
        service_date: '2026-10-12',
        description: 'Coronary Angiogram & Cardiac Biomarker Labs',
        category: 'diagnostics_labs',
        quantity: 1,
        unit_price_inr: 34000,
        billed_amount_inr: 34000,
        tpa_deducted_inr: 0,
        tpa_deduction_type: 'none',
        tpa_deduction_reason: '',
        needs_confirmation: false,
      },
      {
        item_id: 'LI-08',
        page_number: 2,
        service_date: '2026-10-14',
        description: 'Bedside Echocardiography & Holter Diagnostics',
        category: 'diagnostics_labs',
        quantity: 1,
        unit_price_inr: 39000,
        billed_amount_inr: 39000,
        tpa_deducted_inr: 0,
        tpa_deduction_type: 'none',
        tpa_deduction_reason: '',
        needs_confirmation: false,
      },
      {
        item_id: 'LI-09',
        page_number: 3,
        service_date: '2026-10-13',
        description: 'Sterile Gloves, PPE Kit & Disposable Syringes (List I)',
        category: 'consumables_list1',
        quantity: 1,
        unit_price_inr: 5400,
        billed_amount_inr: 5400,
        tpa_deducted_inr: 0,
        tpa_deduction_type: 'none',
        tpa_deduction_reason: 'Covered under Shield+ Rider',
        needs_confirmation: false,
      },
      {
        item_id: 'LI-10',
        page_number: 3,
        service_date: '2026-10-12',
        description: 'Admission Kit, File Opening & Housekeeping Hygiene Pack',
        category: 'subsumed_room_list2',
        quantity: 1,
        unit_price_inr: 3400,
        billed_amount_inr: 3400,
        tpa_deducted_inr: 3400,
        tpa_deduction_type: 'non_payable_subsumed',
        tpa_deduction_reason: 'Non-payable room overhead',
        needs_confirmation: false,
      },
      {
        item_id: 'LI-11',
        page_number: 3,
        service_date: '2026-10-13',
        description: 'Surgical Blades, Cotton, Gauze & Bandage Pack',
        category: 'subsumed_procedure_list3',
        quantity: 1,
        unit_price_inr: 4300,
        billed_amount_inr: 4300,
        tpa_deducted_inr: 4300,
        tpa_deduction_type: 'non_payable_subsumed',
        tpa_deduction_reason: 'Non-payable procedure consumable',
        needs_confirmation: false,
      },
      {
        item_id: 'LI-12',
        page_number: 3,
        service_date: '2026-10-12',
        description: 'Hospital Registration & MRD File Charges',
        category: 'subsumed_treatment_list4',
        quantity: 1,
        unit_price_inr: 1500,
        billed_amount_inr: 1500,
        tpa_deducted_inr: 1500,
        tpa_deduction_type: 'non_payable_subsumed',
        tpa_deduction_reason: 'Non-payable registration overhead',
        needs_confirmation: false,
      },
    ],
  };
}

test('formatInr formats Indian rupee numbering cleanly', () => {
  assert.equal(formatInr(285000), '₹2,85,000');
  assert.equal(formatInr(38400), '₹38,400');
  assert.equal(formatInr(0), '₹0');
  assert.equal(formatInr(-1500), '-₹1,500');
});

test('computeProportionateRatio calculates exact ratio and guards against null/zero caps', () => {
  assert.equal(Number(computeProportionateRatio(5000, 7500).toFixed(4)), 0.3333);
  assert.equal(computeProportionateRatio(null, 7500), 0);
  assert.equal(computeProportionateRatio(5000, 0), 0);
  assert.equal(computeProportionateRatio(8000, 7500), 0);
});

test('Ananya canonical cardiac case catches exact ₹38,400 (₹9,200 Hospital + ₹29,200 TPA)', () => {
  const report = runDeterministicIrdaiAudit(buildAnanyaCanonicalBundle());

  assert.equal(report.summary.total_billed_inr, 285000);
  assert.equal(report.summary.tpa_approved_inr, 168000);
  assert.equal(report.summary.out_of_pocket_gap_inr, 117000);
  assert.equal(report.summary.proportionate_deduction_percent, 33.3);
  assert.equal(report.summary.hospital_challenge_inr, 9200);
  assert.equal(report.summary.tpa_challenge_inr, 29200);
  assert.equal(report.summary.total_recoverable_inr, 38400);
  assert.equal(report.hospital_findings.length, 3);
  assert.equal(report.tpa_findings.length, 3);
  assert.equal(report.summary.items_needing_confirmation, 1);
});

test('Rule 1 catches arithmetic mismatch and same-day duplicate diagnostic/pharmacy billing', () => {
  const bundle = buildAnanyaCanonicalBundle();
  // Introduce arithmetic mismatch: 2 x 1000 = 2000, billed 3500 (+1500 overcharge)
  bundle.line_items.push({
    item_id: 'LI-13',
    page_number: 3,
    service_date: '2026-10-14',
    description: 'Troponin-I Repeat Panel',
    category: 'diagnostics_labs',
    quantity: 2,
    unit_price_inr: 1000,
    billed_amount_inr: 3500,
    tpa_deducted_inr: 0,
    tpa_deduction_type: 'none',
    tpa_deduction_reason: '',
    needs_confirmation: false,
  });
  // Introduce exact same-day duplicate of LI-07
  bundle.line_items.push({
    item_id: 'LI-14',
    page_number: 3,
    service_date: '2026-10-12',
    description: 'Coronary Angiogram & Cardiac Biomarker Labs',
    category: 'diagnostics_labs',
    quantity: 1,
    unit_price_inr: 34000,
    billed_amount_inr: 34000,
    tpa_deducted_inr: 0,
    tpa_deduction_type: 'none',
    tpa_deduction_reason: '',
    needs_confirmation: false,
  });
  bundle.total_billed_inr += 37500;

  const report = runDeterministicIrdaiAudit(bundle);
  const arith = report.findings.find((f) => f.rule_id === 'rule_1_arithmetic_mismatch');
  const dup = report.findings.find((f) => f.rule_id === 'rule_1_duplicate_charge');

  assert.ok(arith, 'Expected arithmetic mismatch finding');
  assert.equal(arith.recoverable_inr, 1500);
  assert.ok(dup, 'Expected same-day duplicate finding');
  assert.equal(dup.recoverable_inr, 34000);
});

test('Rule 3 catches missed Consumables Rider when TPA deducts List I items', () => {
  const bundle = buildAnanyaCanonicalBundle();
  const list1 = bundle.line_items.find((i) => i.item_id === 'LI-09')!;
  list1.tpa_deducted_inr = 5400;
  list1.tpa_deduction_type = 'non_payable_list1';
  list1.tpa_deduction_reason = 'Non-payable consumables';

  const withRider = runDeterministicIrdaiAudit(bundle);
  assert.equal(withRider.summary.tpa_challenge_inr, 29200 + 5400);
  assert.ok(withRider.findings.some((f) => f.rule_id === 'rule_3_missed_consumables_rider'));

  // Disabling the rider should immediately drop the missed-rider finding
  bundle.policy.has_consumables_rider = false;
  const withoutRider = runDeterministicIrdaiAudit(bundle);
  assert.equal(withoutRider.summary.tpa_challenge_inr, 29200);
  assert.equal(
    withoutRider.findings.some((f) => f.rule_id === 'rule_3_missed_consumables_rider'),
    false
  );
});

test('Rule 5 catches Co-Pay wrongly calculated on gross bill instead of net admissible claim', () => {
  const bundle = buildAnanyaCanonicalBundle();
  // Gross bill is 285,000; 20% gross co-pay = 57,000 instead of 20% of 210,000 (42,000) -> ₹15,000 overcharge
  bundle.tpa_approved_inr = 153000;
  bundle.tpa_stated_copay_inr = 57000;

  const report = runDeterministicIrdaiAudit(bundle);
  const copayFinding = report.findings.find((f) => f.rule_id === 'rule_5_copay_ordering_error');
  assert.ok(copayFinding, 'Expected Rule 5 co-pay ordering error');
  assert.equal(copayFinding.recoverable_inr, 15000);
  assert.equal(report.summary.tpa_challenge_inr, 29200 + 15000);
});
