/**
 * Deterministic Local Dispute Exports: Formula-Backed Excel (.xlsx) & Audit PDF (.pdf).
 *
 * Generates downloadable Excel workbooks (using ExcelJS with real live `=SUM(...)`
 * formulas) and formal IRDAI Dispute Summary PDFs (using PDFKit) in <100ms right
 * after the policyholder confirms audited figures—never blocked by external sandboxes.
 */

import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { BILL_CATEGORY_LABELS, DEDUCTION_TYPE_LABELS } from '../../src/data/irdaiAnnexureI.ts';
import { formatInr } from '../../src/engine/irdaiAuditEngine.ts';
import type { AuditReport, ExtractedClaimBundle } from '../../src/types/claim.ts';

/**
 * Generates a formatted, formula-backed `.xlsx` Audit Workbook containing:
 *  Sheet 1: Executive Summary (Hospital vs TPA recovery totals + policy clause quotes)
 *  Sheet 2: Itemized Bill & Deductions (with live Excel `=SUM(...)` formulas)
 *  Sheet 3: IRDAI Audit Findings (with circular citations & recommended actions)
 */
export async function generateAuditExcelBuffer(
  bundle: ExtractedClaimBundle,
  report: AuditReport
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ClaimKavach IRDAI Audit Engine';
  workbook.created = new Date();

  const headerFill: ExcelJS.Fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1E3A8A' },
  };
  const headerFont: Partial<ExcelJS.Font> = {
    bold: true,
    color: { argb: 'FFFFFFFF' },
    size: 11,
  };
  const inrNumFmt = '₹#,##0';

  // ---------------- SHEET 1: Executive Summary ----------------
  const summarySheet = workbook.addWorksheet('Executive Summary');
  summarySheet.columns = [
    { header: 'Metric / Clause', key: 'label', width: 38 },
    { header: 'Verified Value', key: 'value', width: 48 },
  ];
  summarySheet.getRow(1).eachCell((cell) => {
    cell.fill = headerFill;
    cell.font = headerFont;
  });

  const summaryRows: Array<[string, string | number, boolean?]> = [
    ['Hospital Name', bundle.hospital_name],
    ['Patient Name', bundle.patient_name || 'Policyholder'],
    ['Claim Reference', bundle.claim_number || 'N/A'],
    ['Insurer & Policy', `${bundle.policy.insurer_name} — ${bundle.policy.policy_name || ''}`],
    ['Total Hospital Bill (INR)', report.summary.total_billed_inr, true],
    ['TPA Approved Amount (INR)', report.summary.tpa_approved_inr, true],
    ['Out-of-Pocket Gap (INR)', report.summary.out_of_pocket_gap_inr, true],
    ['Hospital Desk Challenge — Lists II/III/IV & Math (INR)', report.summary.hospital_challenge_inr, true],
    ['TPA / Insurer Challenge — Exempt Cuts & Rider (INR)', report.summary.tpa_challenge_inr, true],
    ['Total Flagged Recoverable Overcharges (INR)', report.summary.total_recoverable_inr, true],
    ['Room Rent Cap (Policy)', bundle.policy.room_rent_limit_per_day_inr ? formatInr(bundle.policy.room_rent_limit_per_day_inr) + '/day' : 'Category-based / Verify'],
    ['Actual Room Rent Billed', `${formatInr(bundle.actual_room_rent_per_day_inr)}/day (${bundle.room_days} days)`],
    ['Proportionate Deduction Ratio', `${report.summary.proportionate_deduction_percent}%`],
    ['Consumables Rider Active', bundle.policy.has_consumables_rider ? 'Yes (IRDAI List I Covered)' : 'No'],
    ['Policy Co-Pay Percentage', `${bundle.policy.copay_percent}%`],
    ['Room Rent Clause Quote', bundle.policy.room_rent_clause_quote],
    ['Consumables Clause Quote', bundle.policy.consumables_clause_quote],
    ['Disclaimer', 'For caregiver and policyholder understanding only—verify billing changes with hospital desk, TPA, or insurer, and clinical changes with your doctor or pharmacist.'],
  ];

  for (const [label, value, isCurrency] of summaryRows) {
    const row = summarySheet.addRow({ label, value });
    if (isCurrency && typeof value === 'number') {
      row.getCell(2).numFmt = inrNumFmt;
      row.getCell(2).font = { bold: true };
    }
  }

  // ---------------- SHEET 2: Itemized Bill Audit (Live Formulas) ----------------
  const itemsSheet = workbook.addWorksheet('Itemized Bill Audit');
  itemsSheet.columns = [
    { header: 'Item ID', key: 'item_id', width: 10 },
    { header: 'Date', key: 'service_date', width: 13 },
    { header: 'Page', key: 'page_number', width: 8 },
    { header: 'Description', key: 'description', width: 42 },
    { header: 'IRDAI Category', key: 'category', width: 28 },
    { header: 'Qty', key: 'quantity', width: 8 },
    { header: 'Unit Price (₹)', key: 'unit_price_inr', width: 15 },
    { header: 'Expected (Qty×Rate)', key: 'expected_formula', width: 18 },
    { header: 'Billed (₹)', key: 'billed_amount_inr', width: 15 },
    { header: 'TPA Deducted (₹)', key: 'tpa_deducted_inr', width: 17 },
    { header: 'Deduction Type', key: 'tpa_deduction_type', width: 22 },
    { header: 'TPA Reason', key: 'tpa_deduction_reason', width: 32 },
  ];
  itemsSheet.getRow(1).eachCell((cell) => {
    cell.fill = headerFill;
    cell.font = headerFont;
  });

  bundle.line_items.forEach((item, index) => {
    const excelRowNum = index + 2;
    const row = itemsSheet.addRow({
      item_id: item.item_id,
      service_date: item.service_date || '-',
      page_number: item.page_number,
      description: item.description,
      category: BILL_CATEGORY_LABELS[item.category] || item.category,
      quantity: item.quantity,
      unit_price_inr: item.unit_price_inr,
      expected_formula: { formula: `F${excelRowNum}*G${excelRowNum}` },
      billed_amount_inr: item.billed_amount_inr,
      tpa_deducted_inr: item.tpa_deducted_inr,
      tpa_deduction_type: DEDUCTION_TYPE_LABELS[item.tpa_deduction_type] || item.tpa_deduction_type,
      tpa_deduction_reason: item.tpa_deduction_reason || '-',
    });
    ['G', 'H', 'I', 'J'].forEach((col) => {
      row.getCell(col).numFmt = inrNumFmt;
    });
  });

  const lastDataRow = Math.max(2, bundle.line_items.length + 1);
  const totalRow = itemsSheet.addRow({
    item_id: 'TOTAL',
    description: 'Formula-Verified Totals',
    expected_formula: { formula: `SUM(H2:H${lastDataRow})` },
    billed_amount_inr: { formula: `SUM(I2:I${lastDataRow})` },
    tpa_deducted_inr: { formula: `SUM(J2:J${lastDataRow})` },
  });
  totalRow.font = { bold: true };
  ['H', 'I', 'J'].forEach((col) => {
    totalRow.getCell(col).numFmt = inrNumFmt;
  });

  // ---------------- SHEET 3: IRDAI Audit Findings ----------------
  const findingsSheet = workbook.addWorksheet('IRDAI Findings');
  findingsSheet.columns = [
    { header: 'Finding ID', key: 'finding_id', width: 12 },
    { header: 'Challenge Target', key: 'target', width: 16 },
    { header: 'Rule', key: 'rule_label', width: 34 },
    { header: 'Line Item', key: 'item_description', width: 36 },
    { header: 'Recoverable (₹)', key: 'recoverable_inr', width: 16 },
    { header: 'IRDAI Circular / Basis', key: 'circular_ref', width: 34 },
    { header: 'Explanation', key: 'explanation', width: 52 },
    { header: 'Action Step', key: 'action_instruction', width: 46 },
  ];
  findingsSheet.getRow(1).eachCell((cell) => {
    cell.fill = headerFill;
    cell.font = headerFont;
  });

  report.findings.forEach((f) => {
    const row = findingsSheet.addRow({
      finding_id: f.finding_id,
      target: f.target.toUpperCase(),
      rule_label: f.rule_label,
      item_description: f.item_description,
      recoverable_inr: f.recoverable_inr,
      circular_ref: f.circular_ref,
      explanation: f.explanation,
      action_instruction: f.action_instruction,
    });
    row.getCell('E').numFmt = inrNumFmt;
    row.getCell('E').font = { bold: true };
  });

  if (report.findings.length > 0) {
    const lastFindRow = report.findings.length + 1;
    const sumRow = findingsSheet.addRow({
      finding_id: 'TOTAL',
      item_description: 'Total Flagged Recoverable Overcharges',
      recoverable_inr: { formula: `SUM(E2:E${lastFindRow})` },
    });
    sumRow.font = { bold: true };
    sumRow.getCell('E').numFmt = inrNumFmt;
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * Generates a clean, formal IRDAI Dispute Summary PDF using PDFKit (<100ms).
 */
export async function generateDisputePdfBuffer(
  bundle: ExtractedClaimBundle,
  report: AuditReport
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 48, size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header
    doc
      .fillColor('#1E3A8A')
      .fontSize(20)
      .font('Helvetica-Bold')
      .text('ClaimKavach — Verified IRDAI Claim Audit & Dispute Summary');
    doc
      .moveDown(0.3)
      .fillColor('#475569')
      .fontSize(9.5)
      .font('Helvetica')
      .text(
        `Generated ${new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}  |  Claim Ref: ${bundle.claim_number || 'N/A'}  |  Hospital: ${bundle.hospital_name}`
      );

    doc
      .moveDown(0.8)
      .rect(48, doc.y, 499, 34)
      .fill('#FEF3C7')
      .fillColor('#92400E')
      .fontSize(8.5)
      .font('Helvetica-Bold')
      .text(
        'SAFETY & INFORMED REVIEW NOTICE: For caregiver and policyholder understanding only—confirm billing adjustments with the hospital billing desk, TPA, or insurer, and confirm any clinical or discharge changes with your doctor or pharmacist.',
        56,
        doc.y + 8,
        { width: 483 }
      );

    doc.moveDown(1.8);

    // Executive KPI Strip
    doc.fillColor('#0F172A').fontSize(13).font('Helvetica-Bold').text('1. Verified Financial Summary');
    doc.moveDown(0.4).fontSize(10).font('Helvetica');

    const lines = [
      `Patient: ${bundle.patient_name || 'Policyholder'}   |   Insurer: ${bundle.policy.insurer_name} (${bundle.policy.policy_name || 'Health Policy'})`,
      `Total Hospital Bill: ${formatInr(report.summary.total_billed_inr)}   |   TPA Approved: ${formatInr(report.summary.tpa_approved_inr)}   |   Out-of-Pocket Gap: ${formatInr(report.summary.out_of_pocket_gap_inr)}`,
      `Flagged Hospital Desk Recovery (IRDAI Lists II/III/IV & Math): ${formatInr(report.summary.hospital_challenge_inr)}`,
      `Flagged TPA / Insurer Recovery (Exempt Proportionate Cuts / Rider / Co-pay): ${formatInr(report.summary.tpa_challenge_inr)}`,
      `TOTAL VERIFIED RECOVERABLE OVERCHARGES: ${formatInr(report.summary.total_recoverable_inr)}`,
    ];
    lines.forEach((line, i) => {
      if (i === lines.length - 1) {
        doc.font('Helvetica-Bold').fillColor('#15803D').text(line);
      } else {
        doc.font('Helvetica').fillColor('#1E293B').text(line);
      }
      doc.moveDown(0.25);
    });

    // Policy Clauses Verified
    doc.moveDown(0.6).fillColor('#0F172A').fontSize(13).font('Helvetica-Bold').text('2. Confirmed Policy Clause Quotes');
    doc.moveDown(0.3).fontSize(9.5).font('Helvetica').fillColor('#334155');
    doc.text(`• Room Rent Cap: ${bundle.policy.room_rent_clause_quote}`);
    doc.moveDown(0.2);
    doc.text(`• Consumables Rider (${bundle.policy.has_consumables_rider ? 'Active' : 'Not Active'}): ${bundle.policy.consumables_clause_quote}`);
    if (bundle.policy.copay_percent > 0) {
      doc.moveDown(0.2);
      doc.text(`• Co-Payment (${bundle.policy.copay_percent}%): ${bundle.policy.copay_clause_quote || 'Applies on net admissible amount after valid deductions.'}`);
    }

    // Section 3: Hospital Desk Items
    doc.moveDown(0.8).fillColor('#0F172A').fontSize(13).font('Helvetica-Bold').text(`3. Ask Hospital Billing Desk (${formatInr(report.summary.hospital_challenge_inr)})`);
    doc.moveDown(0.3).fontSize(9.5).font('Helvetica').fillColor('#1E293B');
    if (report.hospital_findings.length === 0) {
      doc.text('No hospital-side unbundled or arithmetic overcharges flagged.');
    } else {
      report.hospital_findings.forEach((f, idx) => {
        doc
          .font('Helvetica-Bold')
          .text(`${idx + 1}. ${f.item_description} — ${formatInr(f.hospital_recoverable_inr)}`);
        doc
          .font('Helvetica')
          .fillColor('#475569')
          .text(`   Basis: ${f.circular_ref} | ${f.explanation}`);
        doc.fillColor('#1E293B').moveDown(0.3);
      });
    }

    // Section 4: TPA / Insurer Challenge Items
    doc.moveDown(0.6).fillColor('#0F172A').fontSize(13).font('Helvetica-Bold').text(`4. Dispute with TPA / Insurer Grievance Desk (${formatInr(report.summary.tpa_challenge_inr)})`);
    doc.moveDown(0.3).fontSize(9.5).font('Helvetica').fillColor('#1E293B');
    if (report.tpa_findings.length === 0) {
      doc.text('No TPA-side proportionate deduction or rider overcharges flagged.');
    } else {
      report.tpa_findings.forEach((f, idx) => {
        doc
          .font('Helvetica-Bold')
          .text(`${idx + 1}. ${f.item_description} — ${formatInr(f.tpa_recoverable_inr)}`);
        doc
          .font('Helvetica')
          .fillColor('#475569')
          .text(`   Basis: ${f.circular_ref} | ${f.explanation}`);
        doc.fillColor('#1E293B').moveDown(0.3);
      });
    }

    // Regulatory Reference Footer
    doc
      .moveDown(0.8)
      .fontSize(8.5)
      .fillColor('#64748B')
      .text(
        'Regulatory References: IRDAI/HLT/REG/CIR/76/09/2019 (27 Sep 2019 — Modification Guidelines on Standardization in Health Insurance, Annexure I Lists I–IV) and IRDAI/HLT/REG/CIR/151/06/2020 (11 Jun 2020 — Norms on Proportionate Deductions, Clauses 4, 6 & 7).'
      );

    doc.end();
  });
}
