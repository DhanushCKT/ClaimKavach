/**
 * IRDAI Circulars & Annexure I Reference Modal.
 *
 * Displays the exact published IRDAI regulatory references used by ClaimKavach's
 * deterministic audit engine so families and reviewers can verify every citation.
 */

import React from 'react';
import { X } from 'lucide-react';
import { IRDAI_CIRCULARS } from '../data/irdaiAnnexureI';

interface IrdaiRulesModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const IrdaiRulesModal: React.FC<IrdaiRulesModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  const circulars = Object.values(IRDAI_CIRCULARS);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="irdai-rules-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
    >
      <div className="max-h-[86vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h2 id="irdai-rules-title" className="font-display text-xl font-bold text-slate-900">
              Published IRDAI Audit Reference Rules
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Deterministic calculations in ClaimKavach cite only these verified circulars.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close IRDAI rules reference"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 divide-y divide-slate-200">
          {circulars.map((circ) => (
            <section key={circ.id} className="py-5 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 font-mono">
                <span className="font-semibold text-blue-900">{circ.circularNumber}</span>
                <span aria-hidden="true">·</span>
                <span>Dated {circ.date}</span>
              </div>
              <h3 className="mt-1.5 font-display text-base font-semibold text-slate-900">
                {circ.title}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{circ.summary}</p>
              <ul className="mt-3 space-y-2 text-sm text-slate-700">
                {circ.keyClauses.map((clause, idx) => (
                  <li key={idx} className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" aria-hidden="true" />
                    <span>{clause}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="mt-6 flex justify-end border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
