/**
 * ClaimKavach Top Navigation Bar (Strict 3-Zone Contract).
 *
 * Zone 1: Single-line display wordmark (`ClaimKavach`)
 * Zone 2: 4 concise single-line navigation controls (`Upload & Triage`, `Verify & Audit`, `Dispute Kit`, `IRDAI Rules`)
 * Zone 3: 1 primary action (`New Audit`)
 */

import React from 'react';

export type ActiveScreen = 'upload' | 'verify' | 'action';

interface TopBarProps {
  activeScreen: ActiveScreen;
  canAccessVerify: boolean;
  canAccessAction: boolean;
  onNavigate: (screen: ActiveScreen) => void;
  onOpenRules: () => void;
  onOpenAssistant: () => void;
  onResetAudit: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeScreen,
  canAccessVerify,
  canAccessAction,
  onNavigate,
  onOpenRules,
  onOpenAssistant,
  onResetAudit,
}) => {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:gap-8 sm:px-6">
        {/* Zone 1: Single text wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('upload')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-900 rounded"
        >
          ClaimKavach
        </button>

        {/* Zone 2: 4 concise single-line text links */}
        <nav
          aria-label="Audit workflow"
          className="hidden md:flex items-center gap-6 text-sm font-medium"
        >
          <button
            type="button"
            onClick={() => onNavigate('upload')}
            aria-current={activeScreen === 'upload' ? 'page' : undefined}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              activeScreen === 'upload'
                ? 'border-blue-900 text-slate-950 font-semibold'
                : 'border-transparent text-slate-600 hover:text-slate-950'
            }`}
          >
            1. Upload & Triage
          </button>

          <button
            type="button"
            onClick={() => canAccessVerify && onNavigate('verify')}
            disabled={!canAccessVerify}
            aria-current={activeScreen === 'verify' ? 'page' : undefined}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              activeScreen === 'verify'
                ? 'border-blue-900 text-slate-950 font-semibold'
                : canAccessVerify
                  ? 'border-transparent text-slate-600 hover:text-slate-950'
                  : 'border-transparent text-slate-400 cursor-not-allowed'
            }`}
          >
            2. Verify & Audit
          </button>

          <button
            type="button"
            onClick={() => canAccessAction && onNavigate('action')}
            disabled={!canAccessAction}
            aria-current={activeScreen === 'action' ? 'page' : undefined}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              activeScreen === 'action'
                ? 'border-blue-900 text-slate-950 font-semibold'
                : canAccessAction
                  ? 'border-transparent text-slate-600 hover:text-slate-950'
                  : 'border-transparent text-slate-400 cursor-not-allowed'
            }`}
          >
            3. Dispute Kit
          </button>

          <button
            type="button"
            onClick={onOpenRules}
            className="py-1 whitespace-nowrap shrink-0 text-slate-600 hover:text-slate-950 transition-colors border-b-2 border-transparent"
          >
            IRDAI Rules
          </button>

          <button
            type="button"
            onClick={onOpenAssistant}
            className="py-1 whitespace-nowrap shrink-0 text-blue-900 font-semibold hover:text-blue-700 transition-colors border-b-2 border-transparent"
          >
            Ask Assistant
          </button>
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onResetAudit}
            className="rounded-lg bg-blue-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-900 focus-visible:ring-offset-2 whitespace-nowrap shrink-0"
          >
            New Audit
          </button>
        </div>
      </div>

      {/* Compact mobile step row (keeps total sticky height well under 15% of 844px mobile viewport) */}
      <nav
        aria-label="Mobile workflow navigation"
        className="flex md:hidden items-center justify-between border-t border-slate-100 bg-white px-3 py-1.5 text-xs font-medium"
      >
        <button
          type="button"
          onClick={() => onNavigate('upload')}
          className={`px-2 py-1 whitespace-nowrap shrink-0 ${
            activeScreen === 'upload' ? 'text-blue-900 font-semibold' : 'text-slate-600'
          }`}
        >
          1. Upload
        </button>
        <button
          type="button"
          onClick={() => canAccessVerify && onNavigate('verify')}
          disabled={!canAccessVerify}
          className={`px-2 py-1 whitespace-nowrap shrink-0 ${
            activeScreen === 'verify'
              ? 'text-blue-900 font-semibold'
              : canAccessVerify
                ? 'text-slate-600'
                : 'text-slate-400'
          }`}
        >
          2. Verify
        </button>
        <button
          type="button"
          onClick={() => canAccessAction && onNavigate('action')}
          disabled={!canAccessAction}
          className={`px-2 py-1 whitespace-nowrap shrink-0 ${
            activeScreen === 'action'
              ? 'text-blue-900 font-semibold'
              : canAccessAction
                ? 'text-slate-600'
                : 'text-slate-400'
          }`}
        >
          3. Dispute Kit
        </button>
        <button
          type="button"
          onClick={onOpenRules}
          className="px-2 py-1 text-slate-600 whitespace-nowrap shrink-0"
        >
          Rules
        </button>
        <button
          type="button"
          onClick={onOpenAssistant}
          className="px-2 py-1 text-blue-900 font-semibold whitespace-nowrap shrink-0"
        >
          Assistant
        </button>
      </nav>
    </header>
  );
};
