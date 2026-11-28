"""
ClaimKavach Demo Asset Pack Generator.

Generates an internally consistent, realistic Indian health insurance claim demo pack
for Ananya's ₹2,85,000 cardiac hospitalization case:
  1. demo_assets/01_blurry_receipt.jpg     — Intentionally blurred hospital receipt photo for 200ms triage rejection
  2. demo_assets/02_hospital_bill.pdf      — Itemized ₹2,85,000 cardiac hospital bill (12 line items across 3 pages)
  3. demo_assets/03_health_policy.pdf      — Realistic 15-page Indian health policy PDF (₹5k/day room cap on Page 7,
                                             20% senior co-pay on Page 11, Shield+ consumables rider on Page 14)
  4. demo_assets/04_tpa_settlement.pdf     — TPA settlement letter approving ₹1,68,000 with exact ₹38,400 overcharge
                                             (₹9,200 Hospital Lists II/III/IV + ₹29,200 Illegal Proportionate Cuts)

Dependencies: reportlab, pillow (`pip install reportlab pillow`)
"""

from __future__ import annotations

from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

OUTPUT_DIR = Path(__file__).resolve().parent.parent / "demo_assets"


def generate_blurry_receipt_jpg(out_path: Path) -> None:
    """Creates a realistic motion-blurred, low-contrast crumpled receipt JPG."""
    img = Image.new("RGB", (900, 1200), (62, 52, 46))
    draw = ImageDraw.Draw(img)

    # Receipt thermal paper block
    draw.rectangle([150, 90, 750, 1110], fill=(232, 230, 224))
    lines = [
        "BENGALURU HEART HOSPITAL PHARMACY",
        "CASH RECEIPT #RX-99421   14-OCT-2026",
        "----------------------------------------",
        "1. INJ HEPARIN 5000IU       QTY 4   1840",
        "2. TAB CLOPIDOGREL 75MG     QTY 10   420",
        "3. IV CANNULA & DRIP SET    QTY 3   1150",
        "4. CARDIAC MONITOR LEADS    QTY 2   2400",
        "5. STERILE GAUZE & TAPE     QTY 5   1690",
        "----------------------------------------",
        "SUBTOTAL:                        7500.00",
        "GST 12%:                          900.00",
        "TOTAL PAID:                      8400.00",
    ]
    y = 140
    for line in lines:
        draw.text((190, y), line, fill=(45, 45, 45))
        y += 68

    # Apply harsh glare & severe Gaussian blur to simulate shaky phone photo
    draw.ellipse([240, 280, 680, 720], fill=(248, 248, 245))
    blurred = img.filter(ImageFilter.GaussianBlur(radius=9.5))
    blurred.save(out_path, "JPEG", quality=42)


def generate_hospital_bill_pdf(out_path: Path) -> None:
    """Creates the 3-page itemized ₹2,85,000 cardiac hospitalization bill PDF."""
    c = canvas.Canvas(str(out_path), pagesize=A4)
    _, height = A4

    items = [
        ("LI-01", "2026-10-12", "Deluxe Private Room Charges (4 days @ Rs.7,500)", 4, 7500, 30000),
        ("LI-02", "2026-10-12", "Cardiac ICU Stay & Monitoring (2 days @ Rs.18,000)", 2, 18000, 36000),
        ("LI-03", "2026-10-13", "Interventional Cardiologist & Surgeon Fee", 1, 48000, 48000),
        ("LI-04", "2026-10-13", "Cath Lab OT & Procedure Charges", 1, 31800, 31800),
        ("LI-05", "2026-10-13", "Drug-Eluting Coronary Stent (DES Implant)", 1, 33000, 33000),
        ("LI-06", "2026-10-14", "Cardiac Pharmacy & IV Medications", 1, 18600, 18600),
        ("LI-07", "2026-10-12", "Coronary Angiogram & Cardiac Biomarker Labs", 1, 34000, 34000),
        ("LI-08", "2026-10-14", "Bedside Echocardiography & Holter Diagnostics", 1, 39000, 39000),
        ("LI-09", "2026-10-13", "Sterile Gloves, PPE Kit & Disposable Syringes (List I)", 1, 5400, 5400),
        ("LI-10", "2026-10-12", "Admission Kit, File Opening & Housekeeping Hygiene Pack", 1, 3400, 3400),
        ("LI-11", "2026-10-13", "Surgical Blades, Cotton, Gauze & Bandage Pack", 1, 4300, 4300),
        ("LI-12", "2026-10-12", "Hospital Registration & MRD File Charges", 1, 1500, 1500),
    ]

    for page_idx in range(3):
        if page_idx > 0:
            c.showPage()
        y = height - 55
        c.setFont("Helvetica-Bold", 14)
        c.drawString(48, y, "BENGALURU HEART & MULTI-SPECIALTY HOSPITAL")
        y -= 18
        c.setFont("Helvetica", 9)
        c.drawString(48, y, f"FINAL ITEMIZED INPATIENT BILL — PAGE {page_idx + 1} OF 3 | IPD: BHMS-2026-88412")
        y -= 16
        if page_idx == 0:
            c.drawString(48, y, "Patient: Mr. Rajeshwar Rao (66/M) | Admission: 12-Oct-2026 to 16-Oct-2026 (4 Days)")
            y -= 14
            c.drawString(48, y, "Room Category: Deluxe Private A/C (Rs. 7,500/day) | Insurer: KavachCare Health Shield Gold")
            y -= 24
        else:
            y -= 14

        c.setFont("Helvetica-Bold", 9)
        c.drawString(48, y, "ID     Date         Description                                          Qty   Unit (Rs)  Billed (Rs)")
        y -= 12
        c.line(48, y, 545, y)
        y -= 18
        c.setFont("Helvetica", 9)

        chunk = items[page_idx * 4 : (page_idx + 1) * 4]
        for row in chunk:
            c.drawString(
                48,
                y,
                f"{row[0]:<6} {row[1]}   {row[2]:<50} {row[3]:>3}   {row[4]:>8,}   {row[5]:>9,}",
            )
            y -= 24

        if page_idx == 2:
            y -= 16
            c.line(48, y, 545, y)
            y -= 20
            c.setFont("Helvetica-Bold", 11)
            c.drawString(48, y, "GRAND TOTAL HOSPITAL BILL: Rs. 2,85,000")
            y -= 16
            c.setFont("Helvetica", 9.5)
            c.drawString(48, y, "TPA Approved: Rs. 1,68,000   |   Balance Out-of-Pocket Demanded at Desk: Rs. 1,17,000")

    c.save()


def generate_15_page_policy_pdf(out_path: Path) -> None:
    """Creates a realistic 15-page Indian health insurance policy PDF."""
    c = canvas.Canvas(str(out_path), pagesize=A4)
    _, height = A4

    pages = [
        ("POLICY SCHEDULE — KAVACHCARE HEALTH SHIELD GOLD", [
            "Insurer: KavachCare Health Insurance Ltd. (IRDAI Reg. No. 158)",
            "Policy Number: KC-BLR-8841209 | Period: 01-Apr-2026 to 31-Mar-2027",
            "Insured: Mr. Rajeshwar Rao (Age 66) | Proposer: Ananya Rao",
            "Base Sum Insured: Rs. 5,00,000 (Rupees Five Lakh Only)",
            "Active Rider: Shield+ Non-Medical Cover (IRDAI List I Consumables Covered)",
        ]),
        ("SECTION 1: DEFINITIONS", [
            "1.1 Hospitalization means admission in a hospital for a minimum period of 24 inpatient care consecutive hours.",
            "1.2 Reasonable and Customary Charges mean charges for services or supplies standard for the geographic area.",
        ]),
        ("SECTION 2: IN-PATIENT COVERAGE", [
            "Covers Room, Boarding, Nursing, ICU, Surgeon, Anesthetist, Diagnostics, Medicines, and Implants up to Sum Insured.",
        ]),
        ("SECTION 3: PRE & POST HOSPITALIZATION", [
            "Pre-hospitalization up to 60 days and Post-hospitalization up to 90 days are indemnified under this policy.",
        ]),
        ("SECTION 4.1: INTENSIVE CARE UNIT (ICU)", [
            "ICU / ICCU expenses are covered without room-rent proportionate deductions per IRDAI/HLT/REG/CIR/151/06/2020.",
        ]),
        ("SECTION 4 (PPN): NETWORK HOSPITAL BILLING NORMS", [
            "Network hospitals must adhere to IRDAI/HLT/REG/CIR/76/09/2019 Annexure I: Lists II, III & IV items are subsumed.",
        ]),
        ("SECTION 4.2: ROOM RENT LIMIT & PROPORTIONATE DEDUCTION", [
            "Clause 4.2 (Page 7): Room, boarding and nursing expenses are capped at 1% of Sum Insured per day (Rs. 5,000/day).",
            "Clause 4.2(b): Occupying a higher room tariff triggers proportionate deduction ratio = 1 - (Eligible / Actual).",
            "Clause 4.2(c): Per IRDAI/HLT/REG/CIR/151/06/2020 Clauses 4 & 7, NO proportionate deduction applies to ICU, Pharmacy/Medicines, Medical Implants, Diagnostics/Labs, or Fixed Packages.",
        ]),
        ("SECTION 5.1: WAITING PERIODS", [
            "All 30-day, 24-month specific illness, and 36-month PED waiting periods stand completed (continuous policy since 2021).",
        ]),
        ("SECTION 5.2: STANDARD EXCLUSIONS", [
            "Standard IRDAI exclusions apply (cosmetic surgery, unproven experimental treatments, non-medical rest cure).",
        ]),
        ("SECTION 5.3: DEDUCTIBLES & SUB-LIMITS", [
            "Aggregate Policy Deductible: Rs. 0 (Nil). No disease sub-limit applies to coronary angiography/stenting.",
        ]),
        ("SECTION 5.4: SENIOR CITIZEN CO-PAYMENT", [
            "Clause 5.4 (Page 11): Mandatory 20% senior-citizen co-payment applies for insured members aged 61+.",
            "Clause 5.4(b): Co-payment is calculated strictly on the net admissible claim amount AFTER valid non-payable and room-rent deductions, never on the gross bill total.",
        ]),
        ("SECTION 6: CASHLESS & REIMBURSEMENT CLAIMS", [
            "MedBridge Health TPA Pvt. Ltd. processes cashless pre-authorization and final discharge settlement.",
        ]),
        ("SECTION 7: GRIEVANCE REDRESSAL & OMBUDSMAN", [
            "Unresolved claim disputes may be escalated to grievance@kavachcare.example.in and IRDAI Bima Bharosa / Insurance Ombudsman.",
        ]),
        ("SECTION 8.1: OPTIONAL RIDER — SHIELD+ CONSUMABLES COVER", [
            "Clause 8.1 (Page 14): Shield+ Non-Medical Cover Rider is ACTIVE on Policy KC-BLR-8841209.",
            "Covers IRDAI Annexure I List I non-medical consumables (gloves, PPE kits, syringes, masks) up to Sum Insured.",
        ]),
        ("ANNEXURE I: IRDAI STANDARDIZATION SUMMARY", [
            "List I (68 items): Optional consumables — covered under active Shield+ Rider.",
            "List II (37 items): Subsumed into Room Charges | List III (23 items): Subsumed into Procedure/OT | List IV (18 items): Subsumed into Treatment.",
        ]),
    ]

    for page_num, (heading, bullets) in enumerate(pages, start=1):
        if page_num > 1:
            c.showPage()
        y = height - 55
        c.setFont("Helvetica-Bold", 11)
        c.drawString(48, y, f"KAVACHCARE HEALTH INSURANCE LTD. — POLICY WORDING (PAGE {page_num} OF 15)")
        y -= 26
        c.setFont("Helvetica-Bold", 12)
        c.drawString(48, y, heading)
        y -= 24
        c.setFont("Helvetica", 10)
        for para in bullets:
            c.drawString(48, y, para[:102])
            if len(para) > 102:
                y -= 14
                c.drawString(48, y, para[102:204])
            y -= 24

    c.save()


def generate_tpa_settlement_pdf(out_path: Path) -> None:
    """Creates the TPA Settlement Letter PDF with the intentional ₹38,400 overcharge."""
    c = canvas.Canvas(str(out_path), pagesize=A4)
    _, height = A4
    y = height - 55

    c.setFont("Helvetica-Bold", 14)
    c.drawString(48, y, "MEDBRIDGE HEALTH TPA PVT. LTD. — FINAL CLAIM SETTLEMENT LETTER")
    y -= 20
    c.setFont("Helvetica", 9.5)
    c.drawString(48, y, "Claim No: CLM-2026-BLR-90482 | Policy No: KC-BLR-8841209 | Patient: Mr. Rajeshwar Rao")
    y -= 16
    c.drawString(48, y, "Total Bill Claimed: Rs. 2,85,000 | Final Approved: Rs. 1,68,000 | Total Deducted / Co-Pay: Rs. 1,17,000")
    y -= 26

    c.setFont("Helvetica-Bold", 10)
    c.drawString(48, y, "ITEMIZED DEDUCTION SHEET")
    y -= 18
    c.setFont("Helvetica", 9)

    lines = [
        "LI-01 Deluxe Room (Rs.30,000) -> Deducted Rs.10,000 (Valid room rent cap Rs.5,000/day vs Rs.7,500/day)",
        "LI-02 Cardiac ICU (Rs.36,000) -> Deducted Rs.12,000 (33.3% proportionate deduction per room category)",
        "LI-03 Surgeon Fee (Rs.48,000) -> Deducted Rs.16,000 (33.3% proportionate deduction per room category)",
        "LI-04 Cath Lab OT (Rs.31,800) -> Deducted Rs.10,600 (33.3% proportionate deduction per room category)",
        "LI-05 Stent Implant (Rs.33,000) -> Deducted Rs.11,000 (33.3% proportionate deduction per room category)",
        "LI-06 Pharmacy & IV (Rs.18,600) -> Deducted Rs.6,200 (33.3% proportionate deduction per room category)",
        "LI-07 & LI-08 Diagnostics (Rs.73,000) -> Deducted Rs.0 (Approved)",
        "LI-09 Gloves/PPE List I (Rs.5,400) -> Deducted Rs.0 (Approved under Shield+ Consumables Rider)",
        "LI-10 Admission Kit & Housekeeping (Rs.3,400) -> Deducted Rs.3,400 (Non-payable subsumed List II)",
        "LI-11 Surgical Blades, Cotton & Gauze (Rs.4,300) -> Deducted Rs.4,300 (Non-payable subsumed List III)",
        "LI-12 Hospital Registration & MRD (Rs.1,500) -> Deducted Rs.1,500 (Non-payable subsumed List IV)",
    ]
    for line in lines:
        c.drawString(48, y, line)
        y -= 20

    y -= 14
    c.setFont("Helvetica-Bold", 9.5)
    c.drawString(48, y, "Subtotal Line Deductions: Rs. 75,000 | Net Admissible: Rs. 2,10,000")
    y -= 16
    c.drawString(48, y, "20% Senior Citizen Co-Pay on Net Admissible (Rs. 2,10,000): Rs. 42,000")
    y -= 16
    c.drawString(48, y, "FINAL APPROVED: Rs. 1,68,000 | OUT-OF-POCKET BALANCE: Rs. 1,17,000")
    c.save()


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    generate_blurry_receipt_jpg(OUTPUT_DIR / "01_blurry_receipt.jpg")
    generate_hospital_bill_pdf(OUTPUT_DIR / "02_hospital_bill.pdf")
    generate_15_page_policy_pdf(OUTPUT_DIR / "03_health_policy.pdf")
    generate_tpa_settlement_pdf(OUTPUT_DIR / "04_tpa_settlement.pdf")
    print(f"ClaimKavach demo pack generated successfully in {OUTPUT_DIR}")


if __name__ == "__main__":
    main()
