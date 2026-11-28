"""
Deterministic IRDAI Health Insurance Claim Audit Engine & OpenPyXL Exporter.

Processes extracted hospital bill line items and confirmed policy terms against
published IRDAI Circulars:
  - IRDAI/HLT/REG/CIR/76/09/2019 (27 Sep 2019): Annexure I Lists I–IV
  - IRDAI/HLT/REG/CIR/151/06/2020 (11 Jun 2020): Proportionate Deduction Norms

Executes in <5ms with zero LLM arithmetic dependency and exports a clean,
formula-backed `.xlsx` workbook via `openpyxl`.
"""

from __future__ import annotations

import json
import re
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

ANNEXURE_PATH = Path(__file__).resolve().parent.parent / "data" / "irdai_annexure_i.json"


@dataclass
class PolicyTerms:
    insurer_name: str
    sum_insured_inr: float
    room_rent_limit_per_day_inr: float | None
    room_rent_clause_quote: str
    has_consumables_rider: bool
    consumables_clause_quote: str
    copay_percent: float = 0.0
    deductible_inr: float = 0.0
    copay_clause_quote: str = ""
    needs_confirmation: bool = False


@dataclass
class BillLineItem:
    item_id: str
    page_number: int
    description: str
    category: str
    quantity: float
    unit_price_inr: float
    billed_amount_inr: float
    tpa_deducted_inr: float = 0.0
    tpa_deduction_type: str = "none"
    tpa_deduction_reason: str = ""
    service_date: str | None = None
    needs_confirmation: bool = False


@dataclass
class ExtractedClaimBundle:
    hospital_name: str
    actual_room_rent_per_day_inr: float
    room_days: int
    total_billed_inr: float
    tpa_approved_inr: float
    policy: PolicyTerms
    line_items: list[BillLineItem]
    patient_name: str = "Policyholder"
    claim_number: str = "Pending Reference"
    tpa_stated_copay_inr: float | None = None


@dataclass
class AuditFinding:
    finding_id: str
    rule_id: str
    rule_label: str
    target: str  # "hospital" | "tpa" | "both"
    item_id: str | None
    item_description: str
    service_date: str | None
    recoverable_inr: float
    hospital_recoverable_inr: float
    tpa_recoverable_inr: float
    circular_ref: str
    clause_basis: str
    explanation: str
    action_instruction: str


@dataclass
class AuditReport:
    summary: dict[str, Any]
    findings: list[AuditFinding] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "summary": self.summary,
            "findings": [asdict(f) for f in self.findings],
        }


class IrdaiClaimAuditor:
    """Deterministic 5-rule IRDAI hospital bill and TPA claim deduction auditor."""

    DUPLICATE_CHECK_CATEGORIES = {
        "pharmacy_medicines",
        "diagnostics_labs",
        "medical_implants",
        "consumables_list1",
    }

    def __init__(self, annexure_path: Path = ANNEXURE_PATH) -> None:
        with open(annexure_path, "r", encoding="utf-8") as fh:
            self.rules = json.load(fh)
        self.exempt_categories: set[str] = set(self.rules["proportionate_exempt_categories"])
        self.subsumed_meta: dict[str, dict[str, Any]] = self.rules["subsumed_hospital_categories"]

    @staticmethod
    def _normalize_desc(text: str) -> str:
        return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9\s]", " ", text.lower())).strip()

    @staticmethod
    def compute_proportionate_ratio(
        eligible_room_limit: float | None, actual_room_rent: float
    ) -> float:
        """Computes 1 - (Eligible / Actual) safely, guarding against None/zero caps."""
        if not eligible_room_limit or eligible_room_limit <= 0 or actual_room_rent <= 0:
            return 0.0
        if actual_room_rent <= eligible_room_limit:
            return 0.0
        return round(max(0.0, min(1.0, 1.0 - (eligible_room_limit / actual_room_rent))), 4)

    def _infer_subsumed_category(self, item: BillLineItem) -> str | None:
        """Uses explicit category or deterministic Annexure I keyword fallback."""
        if item.category in self.subsumed_meta:
            return item.category
        lowered = item.description.lower()
        for cat_key, meta in self.subsumed_meta.items():
            if any(kw in lowered for kw in meta.get("keywords", [])):
                return cat_key
        return None

    def audit(self, bundle: ExtractedClaimBundle) -> AuditReport:
        """Runs all 5 deterministic IRDAI rules and returns structured findings."""
        findings: list[AuditFinding] = []
        counter = 1

        def next_id() -> str:
            nonlocal counter
            fid = f"AUD-{counter:02d}"
            counter += 1
            return fid

        policy = bundle.policy
        prop_ratio = self.compute_proportionate_ratio(
            policy.room_rent_limit_per_day_inr, bundle.actual_room_rent_per_day_inr
        )

        seen_same_day: dict[str, BillLineItem] = {}
        computed_line_sum = 0.0
        total_line_deductions = 0.0

        for item in bundle.line_items:
            computed_line_sum += item.billed_amount_inr
            total_line_deductions += item.tpa_deducted_inr

            # Rule 1A: Line-item arithmetic check
            expected_billed = round(item.quantity * item.unit_price_inr, 2)
            diff = round(item.billed_amount_inr - expected_billed, 2)
            if item.quantity > 0 and item.unit_price_inr > 0 and abs(diff) >= 1.0:
                overcharge = max(0.0, diff)
                findings.append(
                    AuditFinding(
                        finding_id=next_id(),
                        rule_id="rule_1_arithmetic_mismatch",
                        rule_label="Rule 1 — Arithmetic Billing Discrepancy",
                        target="hospital",
                        item_id=item.item_id,
                        item_description=item.description,
                        service_date=item.service_date,
                        recoverable_inr=overcharge,
                        hospital_recoverable_inr=overcharge,
                        tpa_recoverable_inr=0.0,
                        circular_ref="Standard Billing Verification",
                        clause_basis=f"{item.quantity} × ₹{item.unit_price_inr:,.0f} = ₹{expected_billed:,.0f} vs billed ₹{item.billed_amount_inr:,.0f}",
                        explanation=f"Arithmetic difference of ₹{abs(diff):,.0f} detected on '{item.description}'.",
                        action_instruction="Request revised itemized invoice from the hospital billing desk.",
                    )
                )

            # Rule 1B: Same-day duplicate pharmacy/diagnostic items
            if item.category in self.DUPLICATE_CHECK_CATEGORIES and item.service_date:
                dup_key = f"{item.service_date}::{item.category}::{self._normalize_desc(item.description)}::{round(item.billed_amount_inr)}"
                prior = seen_same_day.get(dup_key)
                if prior:
                    findings.append(
                        AuditFinding(
                            finding_id=next_id(),
                            rule_id="rule_1_duplicate_charge",
                            rule_label="Rule 1 — Same-Day Duplicate Billing",
                            target="hospital",
                            item_id=item.item_id,
                            item_description=item.description,
                            service_date=item.service_date,
                            recoverable_inr=item.billed_amount_inr,
                            hospital_recoverable_inr=item.billed_amount_inr,
                            tpa_recoverable_inr=0.0,
                            circular_ref="Standard Billing Verification",
                            clause_basis=f"Duplicate of {prior.item_id} on {item.service_date}",
                            explanation=f"'{item.description}' was billed twice on {item.service_date} for ₹{item.billed_amount_inr:,.0f}.",
                            action_instruction="Verify pharmacy/lab logs with the hospital billing desk and remove the duplicate entry.",
                        )
                    )
                else:
                    seen_same_day[dup_key] = item

            # Rule 2: IRDAI Lists II, III, IV subsumed hospital charges
            subsumed_cat = self._infer_subsumed_category(item)
            if subsumed_cat and item.billed_amount_inr > 0:
                meta = self.subsumed_meta[subsumed_cat]
                recoverable = (
                    min(item.billed_amount_inr, item.tpa_deducted_inr)
                    if item.tpa_deducted_inr > 0
                    else item.billed_amount_inr
                )
                target = "both" if item.tpa_deduction_type == "non_payable_list1" else "hospital"
                findings.append(
                    AuditFinding(
                        finding_id=next_id(),
                        rule_id="rule_2_subsumed_hospital_item",
                        rule_label=f"Rule 2 — Unbundled {meta['list_name']} Charge",
                        target=target,
                        item_id=item.item_id,
                        item_description=item.description,
                        service_date=item.service_date,
                        recoverable_inr=recoverable,
                        hospital_recoverable_inr=recoverable,
                        tpa_recoverable_inr=0.0,
                        circular_ref=f"{meta['circular_ref']} ({meta['list_name']})",
                        clause_basis=f"Must be subsumed into {meta['subsumed_into']}",
                        explanation=(
                            f"'{item.description}' (₹{recoverable:,.0f}) belongs to {meta['list_name']} "
                            f"and must be absorbed into {meta['subsumed_into']}."
                        ),
                        action_instruction=(
                            f"Request an Unbundled Billing Review at the hospital desk citing {meta['circular_ref']} ({meta['list_name']})."
                        ),
                    )
                )

            # Rule 3: Missed Consumables Rider (IRDAI List I)
            if (
                item.category == "consumables_list1"
                and policy.has_consumables_rider
                and item.tpa_deducted_inr > 0
                and item.tpa_deduction_type in {"non_payable_list1", "non_payable_subsumed", "other"}
            ):
                findings.append(
                    AuditFinding(
                        finding_id=next_id(),
                        rule_id="rule_3_missed_consumables_rider",
                        rule_label="Rule 3 — Missed Consumables Rider (IRDAI List I)",
                        target="tpa",
                        item_id=item.item_id,
                        item_description=item.description,
                        service_date=item.service_date,
                        recoverable_inr=item.tpa_deducted_inr,
                        hospital_recoverable_inr=0.0,
                        tpa_recoverable_inr=item.tpa_deducted_inr,
                        circular_ref="IRDAI/HLT/REG/CIR/76/09/2019 (Annexure I — List I)",
                        clause_basis=policy.consumables_clause_quote,
                        explanation=f"Active Consumables Rider covers List I item '{item.description}', yet TPA deducted ₹{item.tpa_deducted_inr:,.0f}.",
                        action_instruction="Request TPA re-assessment citing the policy Consumables Rider clause.",
                    )
                )

            # Rule 4: Illegal Proportionate Deduction on Protected Categories
            is_prop = item.tpa_deduction_type == "proportionate_deduction" or bool(
                re.search(r"proportion|prop\.?\s*cut|room\s*rent|room\s*cat", item.tpa_deduction_reason, re.I)
            )
            if item.category in self.exempt_categories and item.tpa_deducted_inr > 0 and is_prop:
                findings.append(
                    AuditFinding(
                        finding_id=next_id(),
                        rule_id="rule_4_illegal_proportionate_cut",
                        rule_label="Rule 4 — Prohibited Proportionate Deduction on Exempt Category",
                        target="tpa",
                        item_id=item.item_id,
                        item_description=item.description,
                        service_date=item.service_date,
                        recoverable_inr=item.tpa_deducted_inr,
                        hospital_recoverable_inr=0.0,
                        tpa_recoverable_inr=item.tpa_deducted_inr,
                        circular_ref="IRDAI/HLT/REG/CIR/151/06/2020 (Clauses 4 & 7)",
                        clause_basis=policy.room_rent_clause_quote,
                        explanation=(
                            f"TPA applied a {prop_ratio * 100:.1f}% proportionate cut (₹{item.tpa_deducted_inr:,.0f}) "
                            f"to IRDAI-exempt category '{item.category}' on '{item.description}'."
                        ),
                        action_instruction="Dispute with TPA / Insurer Grievance Desk citing IRDAI/HLT/REG/CIR/151/06/2020 Clauses 4 & 7.",
                    )
                )

        # Rule 5: Co-Pay Ordering Check
        out_of_pocket = max(0.0, round(bundle.total_billed_inr - bundle.tpa_approved_inr, 2))
        net_admissible = max(0.0, bundle.total_billed_inr - total_line_deductions)
        copay_rate = max(0.0, min(100.0, policy.copay_percent)) / 100.0
        expected_copay = round(max(0.0, net_admissible - policy.deductible_inr) * copay_rate)
        implied_copay = (
            bundle.tpa_stated_copay_inr
            if bundle.tpa_stated_copay_inr is not None
            else max(0.0, round(out_of_pocket - total_line_deductions - policy.deductible_inr))
        )
        if copay_rate > 0 and (implied_copay - expected_copay) >= 100:
            copay_overcharge = round(implied_copay - expected_copay)
            findings.append(
                AuditFinding(
                    finding_id=next_id(),
                    rule_id="rule_5_copay_ordering_error",
                    rule_label="Rule 5 — Co-Pay Calculated Before Deductions",
                    target="tpa",
                    item_id=None,
                    item_description=f"Policy Co-Pay ({policy.copay_percent}%) Ordering Check",
                    service_date=None,
                    recoverable_inr=copay_overcharge,
                    hospital_recoverable_inr=0.0,
                    tpa_recoverable_inr=copay_overcharge,
                    circular_ref="IRDAI Standardization — Net Admissible Co-Pay Order",
                    clause_basis=policy.copay_clause_quote or f"Co-pay applies on net admissible ₹{net_admissible:,.0f}",
                    explanation=f"Charged co-pay (₹{implied_copay:,.0f}) exceeds expected {policy.copay_percent}% on net admissible claim (₹{expected_copay:,.0f}) by ₹{copay_overcharge:,.0f}.",
                    action_instruction="Request TPA worksheet proving co-pay was applied after valid non-payable and room deductions.",
                )
            )

        hospital_total = round(sum(f.hospital_recoverable_inr for f in findings))
        tpa_total = round(sum(f.tpa_recoverable_inr for f in findings))

        return AuditReport(
            summary={
                "total_billed_inr": round(bundle.total_billed_inr),
                "computed_line_sum_inr": round(computed_line_sum),
                "tpa_approved_inr": round(bundle.tpa_approved_inr),
                "out_of_pocket_gap_inr": round(out_of_pocket),
                "proportionate_deduction_ratio": prop_ratio,
                "proportionate_deduction_percent": round(prop_ratio * 100, 1),
                "hospital_challenge_inr": hospital_total,
                "tpa_challenge_inr": tpa_total,
                "total_recoverable_inr": hospital_total + tpa_total,
                "findings_count": len(findings),
            },
            findings=findings,
        )


def export_audit_to_excel(
    bundle: ExtractedClaimBundle, report: AuditReport, output_path: str | Path
) -> Path:
    """Exports verified ClaimKavach audit findings to a formatted Excel workbook with live formulas."""
    wb = Workbook()
    header_fill = PatternFill(start_color="1E3A8A", end_color="1E3A8A", fill_type="solid")
    header_font = Font(bold=True, color="FFFFFF", size=11)
    bold_font = Font(bold=True, size=10)
    thin_border = Border(
        left=Side(style="thin", color="CBD5E1"),
        right=Side(style="thin", color="CBD5E1"),
        top=Side(style="thin", color="CBD5E1"),
        bottom=Side(style="thin", color="CBD5E1"),
    )
    inr_fmt = "₹#,##0"

    # Sheet 1: Executive Summary
    ws_sum = wb.active
    ws_sum.title = "Executive Summary"
    ws_sum.append(["Metric / Confirmed Policy Clause", "Verified Value"])
    for cell in ws_sum[1]:
        cell.fill = header_fill
        cell.font = header_font

    summary_rows = [
        ("Hospital", bundle.hospital_name),
        ("Patient", bundle.patient_name),
        ("Claim Reference", bundle.claim_number),
        ("Insurer", bundle.policy.insurer_name),
        ("Total Hospital Bill (INR)", report.summary["total_billed_inr"]),
        ("TPA Approved (INR)", report.summary["tpa_approved_inr"]),
        ("Out-of-Pocket Gap (INR)", report.summary["out_of_pocket_gap_inr"]),
        ("Hospital Desk Recovery — Lists II/III/IV & Math (INR)", report.summary["hospital_challenge_inr"]),
        ("TPA Recovery — Exempt Cuts / Rider / Co-pay (INR)", report.summary["tpa_challenge_inr"]),
        ("Total Flagged Recoverable Overcharges (INR)", report.summary["total_recoverable_inr"]),
        ("Proportionate Deduction Ratio", f"{report.summary['proportionate_deduction_percent']}%"),
        ("Room Rent Clause Quote", bundle.policy.room_rent_clause_quote),
        ("Consumables Rider Quote", bundle.policy.consumables_clause_quote),
    ]
    for label, val in summary_rows:
        ws_sum.append([label, val])
        cell_val = ws_sum.cell(row=ws_sum.max_row, column=2)
        if isinstance(val, (int, float)):
            cell_val.number_format = inr_fmt
            cell_val.font = bold_font

    # Sheet 2: Itemized Bill Audit (Live Excel Formulas)
    ws_items = wb.create_sheet("Itemized Bill Audit")
    item_headers = [
        "Item ID",
        "Date",
        "Page",
        "Description",
        "Category",
        "Qty",
        "Unit Price (₹)",
        "Expected (Qty×Rate)",
        "Billed (₹)",
        "TPA Deducted (₹)",
        "Deduction Type",
    ]
    ws_items.append(item_headers)
    for cell in ws_items[1]:
        cell.fill = header_fill
        cell.font = header_font

    for idx, item in enumerate(bundle.line_items, start=2):
        ws_items.append([
            item.item_id,
            item.service_date or "-",
            item.page_number,
            item.description,
            item.category,
            item.quantity,
            item.unit_price_inr,
            f"=F{idx}*G{idx}",
            item.billed_amount_inr,
            item.tpa_deducted_inr,
            item.tpa_deduction_type,
        ])
        for col_idx in (7, 8, 9, 10):
            ws_items.cell(row=idx, column=col_idx).number_format = inr_fmt

    last_item_row = max(2, len(bundle.line_items) + 1)
    ws_items.append([
        "TOTAL", "", "", "Formula-Verified Totals", "", "", "",
        f"=SUM(H2:H{last_item_row})",
        f"=SUM(I2:I{last_item_row})",
        f"=SUM(J2:J{last_item_row})",
        "",
    ])
    for col_idx in range(1, 12):
        c = ws_items.cell(row=ws_items.max_row, column=col_idx)
        c.font = bold_font
        if col_idx in (8, 9, 10):
            c.number_format = inr_fmt

    # Sheet 3: IRDAI Audit Findings
    ws_find = wb.create_sheet("IRDAI Findings")
    find_headers = [
        "Finding ID", "Target", "Rule", "Line Item", "Recoverable (₹)",
        "IRDAI Circular / Basis", "Explanation", "Action Step",
    ]
    ws_find.append(find_headers)
    for cell in ws_find[1]:
        cell.fill = header_fill
        cell.font = header_font

    for f in report.findings:
        ws_find.append([
            f.finding_id, f.target.upper(), f.rule_label, f.item_description,
            f.recoverable_inr, f.circular_ref, f.explanation, f.action_instruction,
        ])
        ws_find.cell(row=ws_find.max_row, column=5).number_format = inr_fmt
        ws_find.cell(row=ws_find.max_row, column=5).font = bold_font

    if report.findings:
        last_find_row = len(report.findings) + 1
        ws_find.append([
            "TOTAL", "", "", "Total Flagged Recoverable Overcharges",
            f"=SUM(E2:E{last_find_row})", "", "", "",
        ])
        ws_find.cell(row=ws_find.max_row, column=4).font = bold_font
        ws_find.cell(row=ws_find.max_row, column=5).font = bold_font
        ws_find.cell(row=ws_find.max_row, column=5).number_format = inr_fmt

    # Auto-fit columns & apply clean hairline borders
    for ws in (ws_sum, ws_items, ws_find):
        for row in ws.iter_rows():
            for cell in row:
                cell.border = thin_border
                cell.alignment = Alignment(vertical="center", wrap_text=True)
        for col in ws.columns:
            max_len = max(len(str(cell.value or "")) for cell in col)
            ws.column_dimensions[get_column_letter(col[0].column)].width = min(max(12, max_len + 4), 52)

    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out)
    return out
