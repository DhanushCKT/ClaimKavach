/**
 * Curated IRDAI Regulatory Rules & Annexure I Reference Data.
 *
 * Grounded strictly in published IRDAI circulars so neither the deterministic audit
 * engine nor downstream LLM prompts ever fabricate regulatory section numbers:
 *  - IRDAI/HLT/REG/CIR/76/09/2019 (dated 27 Sep 2019): Modification Guidelines on
 *    Standardization in Health Insurance (Annexure I Lists I–IV).
 *  - IRDAI/HLT/REG/CIR/151/06/2020 (dated 11 Jun 2020): Norms on Proportionate
 *    Deductions (Clauses 4, 6 & 7).
 */

import type { BillCategory } from '../types/claim.ts';

export interface IrdaiCircularRef {
  id: string;
  circularNumber: string;
  date: string;
  title: string;
  summary: string;
  keyClauses: string[];
}

export const IRDAI_CIRCULARS: Record<string, IrdaiCircularRef> = {
  standardization_2019: {
    id: 'standardization_2019',
    circularNumber: 'IRDAI/HLT/REG/CIR/76/09/2019',
    date: '27 September 2019',
    title: 'Modification Guidelines on Standardization in Health Insurance (Annexure I)',
    summary:
      'Separates optional non-medical items (List I, 68 items) from hospital-subsumed overhead items (Lists II, III, IV) that must be absorbed into room rent, procedure/OT charges, or treatment charges.',
    keyClauses: [
      'List I (68 Items): Optional items (gloves, PPE kits, syringes, masks) payable when a Consumables / Non-Medical Rider is active.',
      'List II (37 Items): Items subsumed into Room Charges (admission kit, file opening, housekeeping, hygiene/sanitation packs) — not to be unbundled separately.',
      'List III (23 Items): Items subsumed into Procedure / OT Charges (surgical blades, cotton, gauze, bandages, surgical tape, scrub charges).',
      'List IV (18 Items): Items subsumed into Costs of Treatment (registration charges, MRD file charges, administrative admission fees).',
    ],
  },
  proportionate_2020: {
    id: 'proportionate_2020',
    circularNumber: 'IRDAI/HLT/REG/CIR/151/06/2020',
    date: '11 June 2020',
    title: 'Norms on Proportionate Deductions in Health Insurance Claims',
    summary:
      'Restricts insurers and TPAs from applying room-rent proportionate deductions to exempt associate medical expenses that do not vary by room category.',
    keyClauses: [
      'Clause 4 & Clause 7: Insurers/TPAs are strictly prohibited from applying proportionate deductions on Pharmacy & Medicines, Medical Implants & Devices, Diagnostics (Pathology/Radiology), and ICU Charges.',
      'Clause 6: No proportionate deduction is permitted at all if the hospital does not follow differential room-category-based tariff billing.',
      'Formula: Proportionate Deduction Ratio = 1 - (Eligible Room Rent Limit / Actual Room Rent Paid), applicable only to non-exempt room-linked charges.',
    ],
  },
};

/**
 * Categories legally exempt from room-rent proportionate deductions under
 * IRDAI Circular IRDAI/HLT/REG/CIR/151/06/2020 (Clauses 4 & 7).
 */
export const PROPORTIONATE_EXEMPT_CATEGORIES: ReadonlySet<BillCategory> = new Set<BillCategory>([
  'icu',
  'pharmacy_medicines',
  'medical_implants',
  'diagnostics_labs',
  'fixed_package',
]);

/**
 * Categories that IRDAI Annexure I (Circular 76/09/2019) mandates must be subsumed
 * into Room, Procedure/OT, or Treatment charges rather than unbundled separately.
 */
export const SUBSUMED_HOSPITAL_CATEGORIES: ReadonlySet<BillCategory> = new Set<BillCategory>([
  'subsumed_room_list2',
  'subsumed_procedure_list3',
  'subsumed_treatment_list4',
]);

export const SUBSUMED_LIST_METADATA: Record<
  'subsumed_room_list2' | 'subsumed_procedure_list3' | 'subsumed_treatment_list4',
  { listName: string; subsumedInto: string; circular: string }
> = {
  subsumed_room_list2: {
    listName: 'Annexure I — List II',
    subsumedInto: 'Room & Boarding Charges',
    circular: 'IRDAI/HLT/REG/CIR/76/09/2019',
  },
  subsumed_procedure_list3: {
    listName: 'Annexure I — List III',
    subsumedInto: 'Procedure / OT Charges',
    circular: 'IRDAI/HLT/REG/CIR/76/09/2019',
  },
  subsumed_treatment_list4: {
    listName: 'Annexure I — List IV',
    subsumedInto: 'Cost of Treatment Overheads',
    circular: 'IRDAI/HLT/REG/CIR/76/09/2019',
  },
};

export const ANNEXURE_I_KEYWORDS = {
  list1_consumables: [
    'gloves',
    'ppe',
    'syringe',
    'mask',
    'sanitiser',
    'sanitizer',
    'diaper',
    'tissue',
    'thermometer',
    'shoe cover',
    'cap',
    'apron',
    'bedpan',
    'nebulizer kit',
  ],
  list2_room_subsumed: [
    'admission kit',
    'file opening',
    'housekeeping',
    'hygiene',
    'linen',
    'dietician',
    'water bottle',
    'attendant pass',
    'bio-medical waste',
    'biomedical waste',
    'oxygen mask',
    'ward utility',
  ],
  list3_procedure_subsumed: [
    'surgical blade',
    'cotton',
    'gauze',
    'bandage',
    'surgical tape',
    'micropore',
    'betadine',
    'scrub',
    'drape',
    'skin prep',
    'suture needle',
    'dressing pack',
  ],
  list4_treatment_subsumed: [
    'registration',
    'mrd',
    'medical record',
    'documentation',
    'discharge summary fee',
    'admin charge',
    'administrative',
    'case sheet',
  ],
} as const;

export const BILL_CATEGORY_LABELS: Record<BillCategory, string> = {
  room_rent: 'Room & Boarding',
  icu: 'ICU Charges (Protected)',
  surgeon_anesthetist_fee: 'Surgeon / Anesthetist Fee',
  doctor_consultation: 'Doctor Consultation',
  ot_procedure_fee: 'OT / Procedure Charges',
  pharmacy_medicines: 'Pharmacy & Medicines (Protected)',
  medical_implants: 'Medical Implants (Protected)',
  diagnostics_labs: 'Diagnostics & Labs (Protected)',
  fixed_package: 'Fixed Package Treatment (Protected)',
  consumables_list1: 'Consumables (IRDAI List I)',
  subsumed_room_list2: 'Subsumed in Room (List II)',
  subsumed_procedure_list3: 'Subsumed in Procedure (List III)',
  subsumed_treatment_list4: 'Subsumed in Treatment (List IV)',
  other: 'Other Charges',
};

export const DEDUCTION_TYPE_LABELS: Record<string, string> = {
  none: 'No Deduction',
  proportionate_deduction: 'Proportionate Cut',
  non_payable_list1: 'Non-Payable (List I)',
  non_payable_subsumed: 'Subsumed (List II/III/IV)',
  sublimit_cap: 'Sub-limit Cap',
  copay_or_deductible: 'Co-pay / Deductible',
  other: 'Other Deduction',
};
