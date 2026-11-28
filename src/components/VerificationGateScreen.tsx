/**
 * Screen 2: Human-in-the-Loop Verification Gate & Live Deterministic IRDAI Audit.
 *
 * Displays extracted policy terms (with verbatim clause quotes & page numbers)
 * and every editable hospital bill line item. Every edit re-runs the deterministic
 * IRDAI audit engine in <5ms, updating Recoverable Savings (₹) instantaneously.
 * Screen 3 (Action Kit, Regional Audio, Exports & Dispute Letters) remains strictly
 * locked until the policyholder reviews and confirms the audited figures.
 */

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  CheckCircle2,
  MessageSquare,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { BILL_CATEGORY_LABELS, DEDUCTION_TYPE_LABELS } from '../data/irdaiAnnexureI';
import { formatInr } from '../engine/irdaiAuditEngine';
import type {
  AuditReport,
  BillCategory,
  BillLineItem,
  DeductionType,
  ExtractedClaimBundle,
} from '../types/claim';
import { SafetyBanner } from './SafetyBanner';

interface VerificationGateScreenProps {
  bundle: ExtractedClaimBundle;
  auditReport: AuditReport;
  onUpdateBundle: (nextBundle: ExtractedClaimBundle) => void;
  onConfirmAndUnlock: () => void;
  onAskAssistant: (prompt: string) => void;
}

type TableFilter = 'all' | 'flagged' | 'needs_review';

export const VerificationGateScreen: React.FC<VerificationGateScreenProps> = ({
  bundle,
  auditReport,
  onUpdateBundle,
  onConfirmAndUnlock,
  onAskAssistant,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<TableFilter>('all');
  const [hasConfirmedReview, setHasConfirmedReview] = useState(false);

  const flaggedItemIds = useMemo(() => {
    return new Set(
      auditReport.findings.map((f) => f.item_id).filter((id): id is string => Boolean(id))
    );
  }, [auditReport.findings]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bundle.line_items.filter((item) => {
      if (filterMode === 'flagged' && !flaggedItemIds.has(item.item_id)) return false;
      if (filterMode === 'needs_review' && !item.needs_confirmation) return false;
      if (q) {
        const hay = `${item.item_id} ${item.description} ${item.tpa_deduction_reason}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [bundle.line_items, filterMode, flaggedItemIds, searchQuery]);

  const updatePolicyField = <K extends keyof ExtractedClaimBundle['policy']>(
    field: K,
    value: ExtractedClaimBundle['policy'][K]
  ) => {
    setHasConfirmedReview(false);
    onUpdateBundle({
      ...bundle,
      policy: {
        ...bundle.policy,
        [field]: value,
      },
    });
  };

  const updateTopField = <K extends keyof ExtractedClaimBundle>(
    field: K,
    value: ExtractedClaimBundle[K]
  ) => {
    setHasConfirmedReview(false);
    onUpdateBundle({
      ...bundle,
      [field]: value,
    });
  };

  const updateLineItem = <K extends keyof BillLineItem>(
    itemId: string,
    field: K,
    value: BillLineItem[K]
  ) => {
    setHasConfirmedReview(false);
    const nextItems = bundle.line_items.map((item) =>
      item.item_id === itemId ? { ...item, [field]: value } : item
    );
    onUpdateBundle({
      ...bundle,
      line_items: nextItems,
    });
  };

  const removeLineItem = (itemId: string) => {
    setHasConfirmedReview(false);
    onUpdateBundle({
      ...bundle,
      line_items: bundle.line_items.filter((item) => item.item_id !== itemId),
    });
  };

  const addLineItem = () => {
    setHasConfirmedReview(false);
    const nextNum = bundle.line_items.length + 1;
    const newItem: BillLineItem = {
      item_id: `LI-${String(nextNum).padStart(2, '0')}`,
      page_number: 1,
      service_date: new Date().toISOString().slice(0, 10),
      description: 'New Bill Line Item',
      category: 'other',
      quantity: 1,
      unit_price_inr: 0,
      billed_amount_inr: 0,
      tpa_deducted_inr: 0,
      tpa_deduction_type: 'none',
      tpa_deduction_reason: '',
      needs_confirmation: true,
    };
    onUpdateBundle({
      ...bundle,
      line_items: [...bundle.line_items, newItem],
    });
  };

  const { summary } = auditReport;

  return (
    <div className="space-y-6">
      <SafetyBanner />

      {/* Header & Live Recoverable Savings Summary Bar */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 md:flex-row md:items-end">
          <div>
            <p className="text-xs text-slate-500">
              {bundle.hospital_name} · Claim {bundle.claim_number || 'Pending'} ·{' '}
              {bundle.patient_name || 'Policyholder'}
            </p>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-950">
              Review &amp; Confirm Audited Claim Figures
            </h1>
          </div>
          <div className="flex flex-col items-start gap-2 md:items-end">
            <div className="text-left md:text-right">
              <p className="text-xs font-medium text-slate-500">
                Live Recoverable Overcharges · Recalculated in {summary.audit_latency_ms} ms
              </p>
              <p
                data-testid="live-recoverable-total"
                className="mt-0.5 font-mono text-3xl font-bold tabular-nums text-emerald-700"
              >
                {formatInr(summary.total_recoverable_inr)}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                document
                  .getElementById('confirm-audit-figures-checkbox')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
              }
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-900 hover:text-blue-700 whitespace-nowrap"
            >
              Jump to Confirmation Gate
              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* 4-Column Flat Financial Metrics Strip */}
        <div className="mt-5 grid grid-cols-2 gap-6 lg:grid-cols-4">
          <div>
            <p className="text-xs text-slate-500">Total Hospital Bill</p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900">
              {formatInr(summary.total_billed_inr)}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              TPA Approved{' '}
              <span className="font-mono tabular-nums font-medium text-slate-700">
                {formatInr(summary.tpa_approved_inr)}
              </span>
            </p>
          </div>

          <div>
            <p className="text-xs text-slate-500">Out-of-Pocket Gap</p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900">
              {formatInr(summary.out_of_pocket_gap_inr)}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              Prop. Ratio{' '}
              <span className="font-mono tabular-nums font-medium text-slate-700">
                {summary.proportionate_deduction_percent}%
              </span>
            </p>
          </div>

          <div>
            <p className="text-xs text-slate-500">Challenge Hospital Desk</p>
            <p
              data-testid="hospital-challenge-total"
              className="mt-1 font-mono text-xl font-semibold tabular-nums text-rose-700"
            >
              {formatInr(summary.hospital_challenge_inr)}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              {auditReport.hospital_findings.length} IRDAI Lists II–IV / Math flags
            </p>
          </div>

          <div>
            <p className="text-xs text-slate-500">Challenge TPA / Insurer</p>
            <p
              data-testid="tpa-challenge-total"
              className="mt-1 font-mono text-xl font-semibold tabular-nums text-blue-900"
            >
              {formatInr(summary.tpa_challenge_inr)}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              {auditReport.tpa_findings.length} Exempt Prop. Cut / Rider / Co-pay flags
            </p>
          </div>
        </div>
      </section>

      {/* Policy Terms & Verbatim Clause Quotes */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              1. Verify Extracted Policy Clauses
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {bundle.policy.insurer_name} · {bundle.policy.policy_name || 'Health Policy'} · Sum Insured{' '}
              <span className="font-mono tabular-nums">{formatInr(bundle.policy.sum_insured_inr)}</span>
            </p>
          </div>
          {summary.room_cap_missing && (
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              Room limit is category-based — enter eligible hospital room tariff below if applicable
            </p>
          )}
        </div>

        <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Room Rent Limit */}
          <div className="space-y-2">
            <label
              htmlFor="policy-room-limit"
              className="block text-xs font-semibold text-slate-700"
            >
              Eligible Room Rent Limit (₹ / day)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="policy-room-limit"
                type="number"
                min={0}
                step={500}
                value={bundle.policy.room_rent_limit_per_day_inr ?? ''}
                placeholder="e.g. 5000"
                onChange={(e) => {
                  const val = e.target.value.trim();
                  updatePolicyField('room_rent_limit_per_day_inr', val === '' ? null : Number(val));
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-900 focus:outline-none focus:ring-1 focus:ring-blue-900"
              />
            </div>
            <div className="flex items-center justify-between text-xs text-slate-600">
              <label htmlFor="actual-room-rent">Actual Room Billed (₹/day):</label>
              <input
                id="actual-room-rent"
                type="number"
                min={0}
                step={500}
                value={bundle.actual_room_rent_per_day_inr}
                onChange={(e) =>
                  updateTopField('actual_room_rent_per_day_inr', Number(e.target.value) || 0)
                }
                className="w-28 rounded border border-slate-300 px-2 py-1 text-right font-mono text-xs tabular-nums"
              />
            </div>
            <p className="rounded-md bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600">
              <span className="font-semibold text-slate-800">Policy Quote:</span>{' '}
              {bundle.policy.room_rent_clause_quote}
            </p>
          </div>

          {/* Consumables Rider */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-slate-700">
              Consumables / Non-Medical Rider (IRDAI List I)
            </span>
            <label
              htmlFor="consumables-rider-toggle"
              className="flex cursor-pointer items-center gap-3 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 hover:bg-slate-50"
            >
              <input
                id="consumables-rider-toggle"
                type="checkbox"
                checked={bundle.policy.has_consumables_rider}
                onChange={(e) => updatePolicyField('has_consumables_rider', e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-900 focus:ring-blue-900"
              />
              <span className="font-medium">
                {bundle.policy.has_consumables_rider
                  ? 'Active — List I Consumables Covered'
                  : 'Not Active — List I Deductible'}
              </span>
            </label>
            <p className="rounded-md bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600">
              <span className="font-semibold text-slate-800">Policy Quote:</span>{' '}
              {bundle.policy.consumables_clause_quote}
            </p>
          </div>

          {/* Co-Pay & Deductible */}
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="policy-copay-percent"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Co-Pay (%)
                </label>
                <input
                  id="policy-copay-percent"
                  type="number"
                  min={0}
                  max={100}
                  value={bundle.policy.copay_percent}
                  onChange={(e) =>
                    updatePolicyField('copay_percent', Math.max(0, Number(e.target.value) || 0))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-900 focus:outline-none focus:ring-1 focus:ring-blue-900"
                />
              </div>
              <div>
                <label
                  htmlFor="policy-deductible"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Deductible (₹)
                </label>
                <input
                  id="policy-deductible"
                  type="number"
                  min={0}
                  step={1000}
                  value={bundle.policy.deductible_inr}
                  onChange={(e) =>
                    updatePolicyField('deductible_inr', Math.max(0, Number(e.target.value) || 0))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-900 focus:outline-none focus:ring-1 focus:ring-blue-900"
                />
              </div>
            </div>
            <p className="rounded-md bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600">
              <span className="font-semibold text-slate-800">Co-Pay Ordering Check:</span> Expected{' '}
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {formatInr(summary.expected_copay_after_deductions_inr)}
              </span>{' '}
              on net admissible claim vs implied{' '}
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {formatInr(summary.implied_copay_and_deductible_inr)}
              </span>
              .
            </p>
          </div>
        </div>
      </section>

      {/* Editable Itemized Bill Table */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col justify-between gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              2. Verify &amp; Edit Hospital Bill Line Items ({bundle.line_items.length})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Edit any amount, category, or TPA deduction to see Recoverable Savings update live.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Search */}
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Filter line items"
                placeholder="Search items..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-44 rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-900 focus:outline-none"
              />
            </div>

            {/* Segmented Filter Tabs */}
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  ['all', 'All'],
                  ['flagged', `Flagged (${flaggedItemIds.size})`],
                  ['needs_review', `Needs Review (${summary.items_needing_confirmation})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilterMode(key)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    filterMode === key
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={addLineItem}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Row
            </button>
          </div>
        </div>

        {/* High-Density Editable Table */}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[920px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 pr-3 font-semibold">Item &amp; Date</th>
                <th className="py-2.5 px-2 font-semibold">IRDAI Category</th>
                <th className="py-2.5 px-2 text-right font-semibold">Qty</th>
                <th className="py-2.5 px-2 text-right font-semibold">Unit (₹)</th>
                <th className="py-2.5 px-2 text-right font-semibold">Billed (₹)</th>
                <th className="py-2.5 px-2 text-right font-semibold">TPA Cut (₹)</th>
                <th className="py-2.5 px-2 font-semibold">TPA Cut Reason Type</th>
                <th className="py-2.5 pl-2 text-right font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredItems.map((item) => {
                const isFlagged = flaggedItemIds.has(item.item_id);
                return (
                  <tr
                    key={item.item_id}
                    className={`transition-colors hover:bg-slate-50/80 ${
                      isFlagged ? 'bg-rose-50/30' : ''
                    }`}
                  >
                    <td className="py-2.5 pr-3 align-top">
                      <input
                        type="text"
                        aria-label={`Description for ${item.item_id}`}
                        value={item.description}
                        onChange={(e) => updateLineItem(item.item_id, 'description', e.target.value)}
                        className="w-full min-w-[200px] rounded border border-transparent bg-transparent px-1.5 py-1 font-medium text-slate-900 hover:border-slate-300 focus:border-blue-900 focus:bg-white focus:outline-none"
                      />
                      <div className="mt-1 flex items-center gap-2 px-1.5 text-[11px] text-slate-500">
                        <span className="font-mono">{item.item_id}</span>
                        <span aria-hidden="true">·</span>
                        <span>p.{item.page_number}</span>
                        <span aria-hidden="true">·</span>
                        <input
                          type="date"
                          aria-label={`Service date for ${item.item_id}`}
                          value={item.service_date || ''}
                          onChange={(e) =>
                            updateLineItem(item.item_id, 'service_date', e.target.value || null)
                          }
                          className="rounded border border-slate-200 bg-white px-1 py-0.5 font-mono text-[11px] text-slate-700"
                        />
                      </div>
                    </td>

                    <td className="py-2.5 px-2 align-top">
                      <select
                        aria-label={`Category for ${item.item_id}`}
                        value={item.category}
                        onChange={(e) =>
                          updateLineItem(item.item_id, 'category', e.target.value as BillCategory)
                        }
                        className="w-44 rounded border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 focus:border-blue-900 focus:outline-none"
                      >
                        {(Object.entries(BILL_CATEGORY_LABELS) as Array<[BillCategory, string]>).map(
                          ([val, label]) => (
                            <option key={val} value={val}>
                              {label}
                            </option>
                          )
                        )}
                      </select>
                    </td>

                    <td className="py-2.5 px-2 align-top text-right">
                      <input
                        type="number"
                        min={0}
                        aria-label={`Quantity for ${item.item_id}`}
                        value={item.quantity}
                        onChange={(e) =>
                          updateLineItem(item.item_id, 'quantity', Math.max(0, Number(e.target.value) || 0))
                        }
                        className="w-14 rounded border border-slate-200 bg-white px-2 py-1.5 text-right font-mono tabular-nums text-slate-900 focus:border-blue-900 focus:outline-none"
                      />
                    </td>

                    <td className="py-2.5 px-2 align-top text-right">
                      <input
                        type="number"
                        min={0}
                        aria-label={`Unit price for ${item.item_id}`}
                        value={item.unit_price_inr}
                        onChange={(e) =>
                          updateLineItem(
                            item.item_id,
                            'unit_price_inr',
                            Math.max(0, Number(e.target.value) || 0)
                          )
                        }
                        className="w-24 rounded border border-slate-200 bg-white px-2 py-1.5 text-right font-mono tabular-nums text-slate-900 focus:border-blue-900 focus:outline-none"
                      />
                    </td>

                    <td className="py-2.5 px-2 align-top text-right">
                      <input
                        type="number"
                        min={0}
                        aria-label={`Billed amount for ${item.item_id}`}
                        value={item.billed_amount_inr}
                        onChange={(e) =>
                          updateLineItem(
                            item.item_id,
                            'billed_amount_inr',
                            Math.max(0, Number(e.target.value) || 0)
                          )
                        }
                        className="w-24 rounded border border-slate-200 bg-white px-2 py-1.5 text-right font-mono font-semibold tabular-nums text-slate-900 focus:border-blue-900 focus:outline-none"
                      />
                    </td>

                    <td className="py-2.5 px-2 align-top text-right">
                      <input
                        type="number"
                        min={0}
                        aria-label={`TPA deducted amount for ${item.item_id}`}
                        value={item.tpa_deducted_inr}
                        onChange={(e) =>
                          updateLineItem(
                            item.item_id,
                            'tpa_deducted_inr',
                            Math.max(0, Number(e.target.value) || 0)
                          )
                        }
                        className="w-24 rounded border border-slate-200 bg-white px-2 py-1.5 text-right font-mono font-semibold tabular-nums text-rose-700 focus:border-blue-900 focus:outline-none"
                      />
                    </td>

                    <td className="py-2.5 px-2 align-top">
                      <select
                        aria-label={`Deduction type for ${item.item_id}`}
                        value={item.tpa_deduction_type}
                        onChange={(e) =>
                          updateLineItem(
                            item.item_id,
                            'tpa_deduction_type',
                            e.target.value as DeductionType
                          )
                        }
                        className="w-36 rounded border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800 focus:border-blue-900 focus:outline-none"
                      >
                        {Object.entries(DEDUCTION_TYPE_LABELS).map(([val, label]) => (
                          <option key={val} value={val}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="py-2.5 pl-2 align-top text-right">
                      <div className="flex items-center justify-end gap-2">
                        <span
                          className={`text-[11px] font-semibold whitespace-nowrap ${
                            isFlagged
                              ? 'text-rose-700'
                              : item.needs_confirmation
                                ? 'text-amber-800'
                                : 'text-emerald-700'
                          }`}
                        >
                          {isFlagged
                            ? 'Flagged'
                            : item.needs_confirmation
                              ? 'Review'
                              : 'Verified'}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeLineItem(item.item_id)}
                          aria-label={`Delete ${item.description}`}
                          className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredItems.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-xs text-slate-500">
                    No line items match your current filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Flagged Findings Summary + Mandatory Human Confirmation Gate */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="font-display text-lg font-semibold text-slate-900">
          3. Live IRDAI Findings Preview ({auditReport.findings.length})
        </h2>

        {auditReport.findings.length === 0 ? (
          <p className="mt-3 text-sm text-slate-600">
            No IRDAI overcharges or deduction violations flagged with the current figures.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-200">
            {auditReport.findings.map((finding) => (
              <li key={finding.finding_id} className="py-3.5 first:pt-0">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <p className="text-xs text-slate-500">
                      <span className="font-semibold text-slate-800">
                        {finding.target === 'hospital'
                          ? 'Hospital Billing Desk'
                          : finding.target === 'tpa'
                            ? 'TPA / Insurer'
                            : 'Hospital & TPA'}
                      </span>{' '}
                      · {finding.rule_label} · <span className="font-mono">{finding.circular_ref}</span>
                    </p>
                    <p className="mt-1 text-sm font-semibold text-slate-900">
                      {finding.item_description}
                    </p>
                  </div>
                  <span className="font-mono text-base font-bold tabular-nums text-emerald-700">
                    +{formatInr(finding.recoverable_inr)}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-start justify-between gap-2">
                  <p className="flex-1 text-xs leading-relaxed text-slate-600">
                    {finding.explanation}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      onAskAssistant(
                        `Explain how to challenge "${finding.item_description}" (${formatInr(
                          finding.recoverable_inr
                        )}) citing ${finding.circular_ref} and give me polite desk wording.`
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-blue-900/40 hover:text-blue-900 whitespace-nowrap shrink-0"
                  >
                    <MessageSquare className="h-3 w-3" aria-hidden="true" />
                    Ask Assistant
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {/* Explicit Human Verification Gate */}
        <div className="mt-6 border-t border-slate-200 pt-5">
          <label
            htmlFor="confirm-audit-figures-checkbox"
            className="flex cursor-pointer items-start gap-3 text-sm text-slate-800"
          >
            <input
              id="confirm-audit-figures-checkbox"
              type="checkbox"
              checked={hasConfirmedReview}
              onChange={(e) => setHasConfirmedReview(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-900 focus:ring-blue-900"
            />
            <span>
              <strong className="font-semibold text-slate-950">
                I confirm these extracted policy clauses and hospital bill figures
              </strong>{' '}
              and understand that dispute letters, Excel/PDF exports, and regional voice guidance are strictly informational billing aids—not legal guarantees or medical advice.
            </span>
          </label>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
            <p className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              Unlocks Screen 3: Split Action Plan, Regional Voice Brief, Excel/PDF &amp; Dispute Letters
            </p>
            <button
              type="button"
              disabled={!hasConfirmedReview}
              onClick={onConfirmAndUnlock}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-900 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 whitespace-nowrap shrink-0"
            >
              Confirm Verified Figures &amp; Unlock Action Kit
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
