/**
 * Realistic Anonymized Demo Pack Generator for ClaimKavach.
 *
 * Dynamically builds Ananya's complete, internally consistent ₹2,85,000 cardiac
 * hospitalization demo pack as genuine PDF files + the real blurry receipt JPEG:
 *  1. `01_blurry_receipt.jpg` — Heavily blurred receipt photo for 200ms triage rejection test.
 *  2. `02_hospital_bill.pdf` — Itemized ₹2,85,000 cardiac hospital invoice (12 line items).
 *  3. `03_health_policy.pdf` — Realistic 15-page Indian health policy PDF (₹5,000/day room cap on Page 7,
 *     20% senior co-pay on Page 11, Shield+ List I Consumables Rider on Page 14).
 *  4. `04_tpa_settlement.pdf` — TPA Claim Settlement Letter approving ₹1,68,000 with exact ₹38,400
 *     recoverable overcharges (₹9,200 Hospital Lists II/III/IV + ₹29,200 Illegal TPA Proportionate Cuts).
 */

import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import type { UploadedDocPayload } from '../../src/types/claim.ts';

const BLURRY_IMAGE_PATH = path.resolve(
  process.cwd(),
  'src/assets/images/demo_blurry_receipt_1795767916453.jpg'
);

let cachedFullPack: UploadedDocPayload[] | null = null;

function renderPdfToBuffer(buildFn: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 48, size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    buildFn(doc);
    doc.end();
  });
}

/**
 * Builds the 3-page itemized ₹2,85,000 cardiac hospital bill PDF.
 */
async function buildHospitalBillPdf(): Promise<Buffer> {
  return renderPdfToBuffer((doc) => {
    doc.font('Helvetica-Bold').fontSize(16).text('BENGALURU HEART & MULTI-SPECIALTY HOSPITAL');
    doc.font('Helvetica').fontSize(9.5).text('Indiranagar 100 Feet Road, Bengaluru — 560038 | NABH Accredited | GSTIN: 29AABCB4821K1Z4');
    doc.moveDown(0.5);
    doc.font('Helvetica-Bold').fontSize(12).text('FINAL ITEMIZED HOSPITAL DISCHARGE BILL (INPATIENT)');
    doc.moveDown(0.3).font('Helvetica').fontSize(9.5);
    doc.text('Patient Name: Mr. Rajeshwar Rao (Age 66 / M)        Attendant: Ananya Rao');
    doc.text('IPD No: BHMS-2026-88412        Admission: 12-Oct-2026        Discharge: 16-Oct-2026 (4 Days)');
    doc.text('Diagnosis: Unstable Angina — Coronary Angiography & DES Stent Placement');
    doc.text('Room Category Occupied: Deluxe Private A/C Room (Tariff: Rs. 7,500 / day for 4 days)');
    doc.moveDown(0.7);

    const rows: Array<[string, string, string, string, string, string]> = [
      ['LI-01', '2026-10-12', 'Deluxe Private Room Charges (4 days @ Rs.7,500)', '4', '7,500', '30,000'],
      ['LI-02', '2026-10-12', 'Cardiac ICU Stay & Monitoring (2 days @ Rs.18,000)', '2', '18,000', '36,000'],
      ['LI-03', '2026-10-13', 'Interventional Cardiologist & Surgeon Fee', '1', '48,000', '48,000'],
      ['LI-04', '2026-10-13', 'Cath Lab OT & Procedure Charges', '1', '31,800', '31,800'],
      ['LI-05', '2026-10-13', 'Drug-Eluting Coronary Stent (DES Implant)', '1', '33,000', '33,000'],
      ['LI-06', '2026-10-14', 'Cardiac Pharmacy & IV Medications', '1', '18,600', '18,600'],
      ['LI-07', '2026-10-12', 'Coronary Angiogram & Cardiac Biomarker Labs', '1', '34,000', '34,000'],
      ['LI-08', '2026-10-14', 'Bedside Echocardiography & Holter Diagnostics', '1', '39,000', '39,000'],
      ['LI-09', '2026-10-13', 'Sterile Gloves, PPE Kit & Disposable Syringes (List I)', '1', '5,400', '5,400'],
      ['LI-10', '2026-10-12', 'Admission Kit, File Opening & Housekeeping Hygiene Pack', '1', '3,400', '3,400'],
      ['LI-11', '2026-10-13', 'Surgical Blades, Cotton, Gauze & Bandage Pack', '1', '4,300', '4,300'],
      ['LI-12', '2026-10-12', 'Hospital Registration & MRD File Charges', '1', '1,500', '1,500'],
    ];

    doc.font('Helvetica-Bold').fontSize(9);
    doc.text('ID     Date         Description                                          Qty   Unit (Rs)  Billed (Rs)');
    doc.text('----------------------------------------------------------------------------------------------------');
    doc.font('Helvetica').fontSize(9);

    rows.forEach((r, idx) => {
      if (idx === 4 || idx === 8) {
        doc.addPage();
        doc.font('Helvetica-Bold').fontSize(10).text(`BENGALURU HEART & MULTI-SPECIALTY HOSPITAL — BILL PAGE ${idx === 4 ? 2 : 3}`);
        doc.moveDown(0.5);
        doc.font('Helvetica-Bold').fontSize(9);
        doc.text('ID     Date         Description                                          Qty   Unit (Rs)  Billed (Rs)');
        doc.text('----------------------------------------------------------------------------------------------------');
        doc.font('Helvetica').fontSize(9);
      }
      doc.text(`${r[0].padEnd(6)} ${r[1]}   ${r[2].padEnd(52)} ${r[3].padStart(3)}   ${r[4].padStart(8)}   ${r[5].padStart(9)}`);
      doc.moveDown(0.35);
    });

    doc.moveDown(0.6);
    doc.text('====================================================================================================');
    doc.font('Helvetica-Bold').fontSize(11).text('GRAND TOTAL HOSPITAL BILL: Rs. 2,85,000 (Rupees Two Lakh Eighty-Five Thousand Only)');
    doc.font('Helvetica').fontSize(9).text('TPA Cashless Approved: Rs. 1,68,000   |   Balance Payable by Patient at Discharge Desk: Rs. 1,17,000');
  });
}

/**
 * Builds a realistic 15-page Indian Health Insurance Policy PDF with exact clause
 * quotes on Page 7 (Room Rent 1% cap = Rs.5,000/day), Page 11 (20% Senior Co-Pay),
 * and Page 14 (Shield+ List I Consumables Rider).
 */
async function buildFifteenPagePolicyPdf(): Promise<Buffer> {
  return renderPdfToBuffer((doc) => {
    const sections: Array<{ page: number; heading: string; body: string[] }> = [
      {
        page: 1,
        heading: 'POLICY SCHEDULE — KAVACHCARE HEALTH SHIELD GOLD',
        body: [
          'Insurer: KavachCare Health Insurance Ltd. (IRDAI Reg. No. 158)',
          'Policy Number: KC-BLR-8841209 | Policy Period: 01-Apr-2026 to 31-Mar-2027',
          'Insured Person: Mr. Rajeshwar Rao (Age 66) | Proposer: Ananya Rao',
          'Base Sum Insured: Rs. 5,00,000 (Rupees Five Lakh Only)',
          'Active Optional Add-On Riders: Shield+ Non-Medical Cover (IRDAI List I Consumables Covered)',
          'TPA Partner: MedBridge Health TPA Pvt. Ltd.',
        ],
      },
      {
        page: 2,
        heading: 'SECTION 1: PREAMBLE & DEFINITIONS',
        body: [
          '1.1 Accident means sudden, unforeseen and involuntary event caused by external, visible and violent means.',
          '1.2 Cashless Facility means a facility extended by the insurer to the insured where payments of costs of treatment are directly made to the network provider.',
          '1.3 Hospital means any institution established for in-patient care and day care treatment of illness and/or injuries.',
        ],
      },
      {
        page: 3,
        heading: 'SECTION 2: IN-PATIENT HOSPITALIZATION COVERAGE',
        body: [
          '2.1 We indemnify Reasonable and Customary Charges for medically necessary inpatient hospitalization exceeding 24 consecutive hours.',
          '2.2 Covered heads include Room, Boarding, Nursing, ICU, Surgeon, Anesthetist, Consultants, Diagnostics, Medicines, and Implants.',
        ],
      },
      {
        page: 4,
        heading: 'SECTION 3: DAY CARE PROCEDURES & PRE/POST HOSPITALIZATION',
        body: [
          '3.1 Pre-hospitalization medical expenses incurred up to 60 days prior to admission are covered.',
          '3.2 Post-hospitalization medical expenses incurred up to 90 days post discharge are covered.',
        ],
      },
      {
        page: 5,
        heading: 'SECTION 4.1: ICU & CRITICAL CARE EXPENSES',
        body: [
          '4.1 Intensive Care Unit (ICU) / ICCU charges are covered up to 2% of Sum Insured per day or actuals up to Sum Insured where medically necessary.',
          'Note: Per IRDAI Circular IRDAI/HLT/REG/CIR/151/06/2020, ICU charges are exempt from room-rent proportionate deductions.',
        ],
      },
      {
        page: 6,
        heading: 'SECTION 4 (CONTINUED): NETWORK HOSPITAL BILLING NORMS',
        body: [
          'Network providers empanelled under Preferred Provider Network (PPN) agree to follow IRDAI Standardization Guidelines (Circular IRDAI/HLT/REG/CIR/76/09/2019).',
          'Items in Annexure I Lists II, III, and IV are deemed subsumed into Room, Procedure/OT, and Treatment charges respectively.',
        ],
      },
      {
        page: 7,
        heading: 'SECTION 4.2: ROOM RENT LIMIT & PROPORTIONATE DEDUCTION CLAUSE',
        body: [
          'Clause 4.2 (Page 7): Room, boarding and nursing expenses as provided by the Hospital/Nursing Home are capped at 1% of Sum Insured per day (Rs. 5,000/day for a Rs. 5,00,000 Sum Insured).',
          'Clause 4.2(b): If the Insured occupies a room category with daily tariff exceeding the eligible limit of Rs. 5,000/day, Associate Medical Expenses linked to room category shall be reduced proportionately by the ratio (1 - Eligible Room Rent / Actual Room Rent).',
          'Clause 4.2(c): Strictly in compliance with IRDAI/HLT/REG/CIR/151/06/2020 Clauses 4 & 7, proportionate deduction shall NOT be applied to ICU charges, Pharmacy & Medicines, Medical Implants & Devices, Diagnostics/Labs, or Fixed Package treatments.',
        ],
      },
      {
        page: 8,
        heading: 'SECTION 5.1: WAITING PERIODS',
        body: [
          '5.1 Initial 30-day waiting period applies except for accidental hospitalization.',
          '5.2 Specific illness 24-month waiting period and Pre-Existing Disease (PED) 36-month waiting period completed for this policy (continuous renewal since 2021).',
        ],
      },
      {
        page: 9,
        heading: 'SECTION 5.2: STANDARD EXCLUSIONS',
        body: [
          'Exclusions follow IRDAI Guidelines on Standardization of Exclusions in Health Insurance Contracts (Cosmetic surgery, unproven treatments, rest cure).',
        ],
      },
      {
        page: 10,
        heading: 'SECTION 5.3: DEDUCTIBLES & SUB-LIMITS',
        body: [
          '5.3 Aggregate Policy Deductible: Rs. 0 (Nil deductible under Health Shield Gold Plan).',
          'No disease-wise sub-limit applies to cardiac angiography or coronary stenting beyond standard NPPA stent pricing norms.',
        ],
      },
      {
        page: 11,
        heading: 'SECTION 5.4: SENIOR CITIZEN CO-PAYMENT CLAUSE',
        body: [
          'Clause 5.4 (Page 11): A mandatory 20% senior-citizen co-payment applies for insured members aged 61 years and above.',
          'Clause 5.4(b): Co-payment shall strictly be computed on the net admissible claim amount AFTER applying eligible non-payable and room-rent proportionate deductions, never on the gross hospital invoice total.',
        ],
      },
      {
        page: 12,
        heading: 'SECTION 6: CLAIM INTIMATION & CASHLESS PROCESS',
        body: [
          'Cashless pre-authorization requests must be submitted by the hospital TPA desk within 24 hours of emergency admission.',
        ],
      },
      {
        page: 13,
        heading: 'SECTION 7: GRIEVANCE REDRESSAL & INSURANCE OMBUDSMAN',
        body: [
          'Policyholders may escalate disputed deductions to grievance@kavachcare.example.in within 15 days and escalate unresolved disputes to IRDAI Bima Bharosa / Insurance Ombudsman Bengaluru.',
        ],
      },
      {
        page: 14,
        heading: 'SECTION 8.1: OPTIONAL RIDER — SHIELD+ NON-MEDICAL CONSUMABLES COVER',
        body: [
          'Clause 8.1 (Page 14): Shield+ Non-Medical Cover Rider is ACTIVE on Policy KC-BLR-8841209.',
          'Under this rider, expenses incurred towards IRDAI Annexure I List I optional non-medical items (including sterile gloves, PPE kits, disposable syringes, masks, and ward consumables) are payable up to the Base Sum Insured.',
        ],
      },
      {
        page: 15,
        heading: 'ANNEXURE I — SUMMARY OF IRDAI STANDARDIZATION LISTS',
        body: [
          'List I (68 items): Optional consumables — Covered under active Shield+ Rider.',
          'List II (37 items): Subsumed in Room Charges (admission kit, file opening, housekeeping/hygiene).',
          'List III (23 items): Subsumed in Procedure/OT Charges (surgical blades, cotton, gauze, bandages).',
          'List IV (18 items): Subsumed in Treatment Cost (registration charges, MRD file fees).',
        ],
      },
    ];

    sections.forEach((sec, idx) => {
      if (idx > 0) doc.addPage();
      doc.font('Helvetica-Bold').fontSize(12).text(`KAVACHCARE HEALTH INSURANCE LTD. — POLICY WORDING (PAGE ${sec.page} OF 15)`);
      doc.moveDown(0.4);
      doc.font('Helvetica-Bold').fontSize(11).text(sec.heading);
      doc.moveDown(0.5).font('Helvetica').fontSize(10);
      sec.body.forEach((para) => {
        doc.text(para, { lineGap: 4 });
        doc.moveDown(0.45);
      });
    });
  });
}

/**
 * Builds the TPA Claim Settlement Letter PDF showing ₹1,68,000 approved and the exact
 * intentional deductions yielding ₹38,400 recoverable overcharges.
 */
async function buildTpaSettlementPdf(): Promise<Buffer> {
  return renderPdfToBuffer((doc) => {
    doc.font('Helvetica-Bold').fontSize(15).text('MEDBRIDGE HEALTH TPA PVT. LTD.');
    doc.font('Helvetica').fontSize(9.5).text('Final Cashless Claim Settlement & Deduction Advice (On behalf of KavachCare Health Insurance Ltd.)');
    doc.moveDown(0.5);
    doc.text('Claim Number: CLM-2026-BLR-90482        Policy Number: KC-BLR-8841209');
    doc.text('Patient: Mr. Rajeshwar Rao        Hospital: Bengaluru Heart & Multi-Specialty Hospital');
    doc.text('Total Hospital Bill Claimed: Rs. 2,85,000        Final Approved Payable by Insurer: Rs. 1,68,000');
    doc.text('Total Out-of-Pocket / Deducted Amount: Rs. 1,17,000');
    doc.moveDown(0.6);

    doc.font('Helvetica-Bold').fontSize(10).text('LINE-BY-LINE DEDUCTION WORKSHEET');
    doc.moveDown(0.3).font('Helvetica').fontSize(9);

    const deductions = [
      '1. LI-01 Deluxe Private Room (Billed Rs.30,000) -> Deducted Rs.10,000 | Reason: Proportionate deduction — Room rent capped at Rs.5,000/day vs Rs.7,500/day (33.3% cut)',
      '2. LI-02 Cardiac ICU Stay (Billed Rs.36,000) -> Deducted Rs.12,000 | Reason: 33.3% proportionate deduction applied per room category difference',
      '3. LI-03 Interventional Cardiologist & Surgeon Fee (Billed Rs.48,000) -> Deducted Rs.16,000 | Reason: 33.3% proportionate deduction per room category',
      '4. LI-04 Cath Lab OT & Procedure Charges (Billed Rs.31,800) -> Deducted Rs.10,600 | Reason: 33.3% proportionate deduction per room category',
      '5. LI-05 Drug-Eluting Coronary Stent Implant (Billed Rs.33,000) -> Deducted Rs.11,000 | Reason: 33.3% proportionate deduction applied per room category',
      '6. LI-06 Cardiac Pharmacy & IV Medications (Billed Rs.18,600) -> Deducted Rs.6,200 | Reason: 33.3% proportionate deduction applied per room category',
      '7. LI-07 Coronary Angiogram & Labs (Billed Rs.34,000) -> Deducted Rs.0 | Approved in full',
      '8. LI-08 Bedside Echo & Holter Diagnostics (Billed Rs.39,000) -> Deducted Rs.0 | Approved in full',
      '9. LI-09 Sterile Gloves, PPE & Syringes List I (Billed Rs.5,400) -> Deducted Rs.0 | Approved under Shield+ Consumables Rider',
      '10. LI-10 Admission Kit, File Opening & Housekeeping (Billed Rs.3,400) -> Deducted Rs.3,400 | Reason: Non-payable subsumed hospital room overhead (IRDAI List II)',
      '11. LI-11 Surgical Blades, Cotton, Gauze & Bandage Pack (Billed Rs.4,300) -> Deducted Rs.4,300 | Reason: Non-payable subsumed procedure item (IRDAI List III)',
      '12. LI-12 Hospital Registration & MRD Charges (Billed Rs.1,500) -> Deducted Rs.1,500 | Reason: Non-payable subsumed registration fee (IRDAI List IV)',
    ];

    deductions.forEach((line) => {
      doc.text(line, { lineGap: 3 });
      doc.moveDown(0.35);
    });

    doc.moveDown(0.5);
    doc.font('Helvetica-Bold').fontSize(9.5);
    doc.text('Subtotal Line-Item Deductions: Rs. 75,000');
    doc.text('Net Admissible After Line-Item Deductions: Rs. 2,10,000 (Rs. 2,85,000 - Rs. 75,000)');
    doc.text('Senior Citizen Co-Pay (20% on Net Admissible Rs. 2,10,000): Rs. 42,000');
    doc.text('FINAL APPROVED CASHLESS AMOUNT: Rs. 1,68,000');
    doc.text('BALANCE PAYABLE BY POLICYHOLDER AT HOSPITAL DESK: Rs. 1,17,000');
  });
}

/**
 * Returns Ananya's full 3-PDF demo pack as base64 UploadedDocPayloads (cached in memory).
 */
export async function getAnanyaDemoPack(): Promise<UploadedDocPayload[]> {
  if (cachedFullPack) return cachedFullPack;

  const [billBuf, policyBuf, tpaBuf] = await Promise.all([
    buildHospitalBillPdf(),
    buildFifteenPagePolicyPdf(),
    buildTpaSettlementPdf(),
  ]);

  cachedFullPack = [
    {
      id: 'demo-bill-pdf',
      filename: '02_hospital_bill_ananya_285000.pdf',
      mime_type: 'application/pdf',
      size_bytes: billBuf.length,
      base64_data: billBuf.toString('base64'),
    },
    {
      id: 'demo-policy-pdf',
      filename: '03_health_policy_15pages_kavachcare.pdf',
      mime_type: 'application/pdf',
      size_bytes: policyBuf.length,
      base64_data: policyBuf.toString('base64'),
    },
    {
      id: 'demo-tpa-pdf',
      filename: '04_tpa_settlement_medbridge_168000.pdf',
      mime_type: 'application/pdf',
      size_bytes: tpaBuf.length,
      base64_data: tpaBuf.toString('base64'),
    },
  ];
  return cachedFullPack;
}

/**
 * Returns the real blurry hospital receipt JPEG for live `gemini-decision-1` triage rejection testing.
 */
export function getBlurryDemoReceipt(): UploadedDocPayload {
  const bytes = fs.readFileSync(BLURRY_IMAGE_PATH);
  return {
    id: 'demo-blurry-receipt',
    filename: '01_blurry_hospital_receipt.jpg',
    mime_type: 'image/jpeg',
    size_bytes: bytes.length,
    base64_data: bytes.toString('base64'),
    preview_url: '/src/assets/images/demo_blurry_receipt_1795767916453.jpg',
  };
}
