/**
 * Mandatory Clinical & Billing Safety Disclaimer Banner.
 *
 * Clearly establishes the non-clinical, non-legal-guarantee boundary across
 * Verification Gate (Screen 2) and Action Kit (Screen 3) using clean hairline
 * borders (zero thick left accent stripes).
 */

import React from 'react';
import { ShieldAlert } from 'lucide-react';

interface SafetyBannerProps {
  compact?: boolean;
}

export const SafetyBanner: React.FC<SafetyBannerProps> = ({ compact = false }) => {
  return (
    <aside
      role="note"
      aria-label="Caregiver and billing review notice"
      className={`flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50/80 text-amber-950 ${
        compact ? 'px-4 py-2.5 text-xs' : 'px-4 py-3 text-sm'
      }`}
    >
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" aria-hidden="true" />
      <p className="leading-relaxed">
        <span className="font-semibold">For caregiver understanding only—confirm changes with your doctor or pharmacist.</span>{' '}
        ClaimKavach strictly audits hospital billing arithmetic, policy wording, and published IRDAI Annexure I guidelines; confirm billing revisions directly with your hospital desk, TPA, or insurer.
      </p>
    </aside>
  );
};
