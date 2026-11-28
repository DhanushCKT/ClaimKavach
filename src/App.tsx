/**
 * ClaimKavach Root Application Component.
 *
 * Orchestrates the 3-screen human-in-the-loop claim audit workflow plus the
 * slide-over multi-turn streaming Gemini Claim Assistant:
 *  Screen 1: Upload & Progressive Parallel Triage (`gemini-decision-1`)
 *  Screen 2: Human Verification Gate & Live <5ms Deterministic IRDAI Audit (`gemini-4-neon` + local engine)
 *  Screen 3: Unlocked Action Kit, Auto-Prefetched Vernacular Brief (`gemini-4-hydrogen`),
 *            Studio Voice (`gemini-3.8-flash-tts`), Instant Excel/PDF Exports & Async Sandbox Dispute Kit.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { MessageSquare } from 'lucide-react';
import { ActionKitScreen } from './components/ActionKitScreen';
import { ClaimChatDrawer } from './components/ClaimChatDrawer';
import { IrdaiRulesModal } from './components/IrdaiRulesModal';
import { TopBar, type ActiveScreen } from './components/TopBar';
import { UploadTriageScreen } from './components/UploadTriageScreen';
import { VerificationGateScreen } from './components/VerificationGateScreen';
import { runDeterministicIrdaiAudit } from './engine/irdaiAuditEngine';
import {
  fetchAnanyaDemoPack,
  fetchBlurryDemoReceipt,
  runCrossDocExtraction,
  runSingleFileTriage,
} from './services/apiClient';
import type {
  ChatClaimContext,
  ExtractedClaimBundle,
  UploadedDocPayload,
} from './types/claim';

export default function App() {
  const [activeScreen, setActiveScreen] = useState<ActiveScreen>('upload');
  const [files, setFiles] = useState<UploadedDocPayload[]>([]);
  const [isTriaging, setIsTriaging] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [claimBundle, setClaimBundle] = useState<ExtractedClaimBundle | null>(null);
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [rulesModalOpen, setRulesModalOpen] = useState(false);

  const [chatOpen, setChatOpen] = useState(false);
  const [pendingChatPrompt, setPendingChatPrompt] = useState<string | null>(null);

  // Speculative pre-extraction tracker so Gemini 4 Neon warms up while user reviews triage results
  const speculativeExtractRef = useRef<{
    signature: string;
    promise: Promise<ExtractedClaimBundle>;
  } | null>(null);

  // Live deterministic <5ms IRDAI recalculation whenever claimBundle changes
  const auditReport = useMemo(() => {
    if (!claimBundle) return null;
    return runDeterministicIrdaiAudit(claimBundle);
  }, [claimBundle]);

  // Trigger silent background pre-extraction once triage completes on legible documents
  useEffect(() => {
    if (isTriaging || activeScreen !== 'upload') return;
    const legible = files.filter((f) => f.triage && !f.triage.needs_retake);
    if (legible.length === 0) {
      speculativeExtractRef.current = null;
      return;
    }
    const signature = legible.map((f) => f.id).join('|');
    if (speculativeExtractRef.current?.signature === signature) return;

    const promise = runCrossDocExtraction(legible).then((res) => res.bundle);
    promise.catch(() => {
      // Clear failed warmup so explicit click retries cleanly
      if (speculativeExtractRef.current?.signature === signature) {
        speculativeExtractRef.current = null;
      }
    });
    speculativeExtractRef.current = { signature, promise };
  }, [activeScreen, files, isTriaging]);

  // Grounded context passed to the multi-turn Gemini Claim Assistant
  const chatClaimContext = useMemo<ChatClaimContext | null>(() => {
    if (!claimBundle || !auditReport) return null;
    return {
      hospital_name: claimBundle.hospital_name,
      insurer_name: claimBundle.policy.insurer_name,
      claim_number: claimBundle.claim_number,
      is_confirmed: isConfirmed,
      total_billed_inr: auditReport.summary.total_billed_inr,
      tpa_approved_inr: auditReport.summary.tpa_approved_inr,
      out_of_pocket_gap_inr: auditReport.summary.out_of_pocket_gap_inr,
      hospital_challenge_inr: auditReport.summary.hospital_challenge_inr,
      tpa_challenge_inr: auditReport.summary.tpa_challenge_inr,
      total_recoverable_inr: auditReport.summary.total_recoverable_inr,
      room_rent_limit_per_day_inr: claimBundle.policy.room_rent_limit_per_day_inr,
      actual_room_rent_per_day_inr: claimBundle.actual_room_rent_per_day_inr,
      has_consumables_rider: claimBundle.policy.has_consumables_rider,
      copay_percent: claimBundle.policy.copay_percent,
      room_rent_clause_quote: claimBundle.policy.room_rent_clause_quote,
      consumables_clause_quote: claimBundle.policy.consumables_clause_quote,
      findings: auditReport.findings.map((f) => ({
        target: f.target,
        item_description: f.item_description,
        recoverable_inr: f.recoverable_inr,
        circular_ref: f.circular_ref,
        explanation: f.explanation,
      })),
    };
  }, [auditReport, claimBundle, isConfirmed]);

  const handleOpenAssistant = (prompt?: string) => {
    if (prompt) setPendingChatPrompt(prompt);
    setChatOpen(true);
  };

  /**
   * Fires per-file triage calls concurrently so each file card resolves as soon
   * as its own `gemini-decision-1` call finishes (~450ms for fastest file).
   */
  const triageIncomingFiles = async (incoming: UploadedDocPayload[], replaceExisting = false) => {
    setUploadError(null);
    setFiles((prev) => (replaceExisting ? incoming : [...prev, ...incoming]));
    setIsTriaging(true);
    try {
      const settled = await Promise.allSettled(
        incoming.map(async (file) => {
          const { result } = await runSingleFileTriage(file);
          setFiles((prev) =>
            prev.map((item) => (item.id === file.id ? { ...item, triage: result } : item))
          );
        })
      );
      const firstError = settled.find((s) => s.status === 'rejected');
      if (firstError && firstError.status === 'rejected') {
        const msg =
          firstError.reason instanceof Error
            ? firstError.reason.message
            : 'Document triage failed for one or more files.';
        setUploadError(msg);
      }
    } finally {
      setIsTriaging(false);
    }
  };

  const handleLoadAnanyaDemo = async () => {
    setUploadError(null);
    setIsTriaging(true);
    try {
      const demoFiles = await fetchAnanyaDemoPack();
      await triageIncomingFiles(demoFiles, true);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not load demo pack.');
      setIsTriaging(false);
    }
  };

  const handleTestBlurryReceipt = async () => {
    setUploadError(null);
    setIsTriaging(true);
    try {
      const blurryFile = await fetchBlurryDemoReceipt();
      await triageIncomingFiles([blurryFile], false);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Could not load blurry test photo.');
      setIsTriaging(false);
    }
  };

  const handleRemoveFile = (fileId: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== fileId));
  };

  const handleProceedToExtract = async () => {
    const legibleFiles = files.filter((f) => f.triage && !f.triage.needs_retake);
    if (legibleFiles.length === 0) return;
    setUploadError(null);
    setIsExtracting(true);
    try {
      const signature = legibleFiles.map((f) => f.id).join('|');
      const bundle =
        speculativeExtractRef.current?.signature === signature
          ? await speculativeExtractRef.current.promise
          : (await runCrossDocExtraction(legibleFiles)).bundle;
      setClaimBundle(bundle);
      setIsConfirmed(false);
      setActiveScreen('verify');
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Cross-document extraction failed. Please try again.'
      );
    } finally {
      setIsExtracting(false);
    }
  };

  const handleUpdateBundle = (nextBundle: ExtractedClaimBundle) => {
    setClaimBundle(nextBundle);
    setIsConfirmed(false);
  };

  const handleConfirmAndUnlock = () => {
    if (!claimBundle) return;
    setIsConfirmed(true);
    setActiveScreen('action');
  };

  const handleResetAudit = () => {
    setFiles([]);
    setClaimBundle(null);
    setIsConfirmed(false);
    setUploadError(null);
    setActiveScreen('upload');
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <TopBar
        activeScreen={activeScreen}
        canAccessVerify={Boolean(claimBundle)}
        canAccessAction={Boolean(claimBundle && isConfirmed)}
        onNavigate={setActiveScreen}
        onOpenRules={() => setRulesModalOpen(true)}
        onOpenAssistant={() => handleOpenAssistant()}
        onResetAudit={handleResetAudit}
      />

      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-6">
        {activeScreen === 'upload' && (
          <UploadTriageScreen
            files={files}
            isTriaging={isTriaging}
            isExtracting={isExtracting}
            errorMessage={uploadError}
            onAddFiles={(incoming) => triageIncomingFiles(incoming, false)}
            onRemoveFile={handleRemoveFile}
            onLoadAnanyaDemo={handleLoadAnanyaDemo}
            onTestBlurryReceipt={handleTestBlurryReceipt}
            onProceedToExtract={handleProceedToExtract}
          />
        )}

        {activeScreen === 'verify' && claimBundle && auditReport && (
          <VerificationGateScreen
            bundle={claimBundle}
            auditReport={auditReport}
            onUpdateBundle={handleUpdateBundle}
            onConfirmAndUnlock={handleConfirmAndUnlock}
            onAskAssistant={(prompt) => handleOpenAssistant(prompt)}
          />
        )}

        {activeScreen === 'action' && claimBundle && auditReport && isConfirmed && (
          <ActionKitScreen
            confirmedBundle={claimBundle}
            auditReport={auditReport}
            onBackToVerify={() => setActiveScreen('verify')}
            onAskAssistant={(prompt) => handleOpenAssistant(prompt)}
          />
        )}
      </main>

      <footer className="mt-10 border-t border-slate-200 bg-white pb-6 md:pb-14">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-2 px-4 py-5 text-xs text-slate-500 sm:flex-row sm:items-center sm:px-6">
          <p>
            ClaimKavach · Indian Hospital Bill &amp; Health Insurance Claim Auditor
          </p>
          <p>
            Audits billing math &amp; published IRDAI circulars (76/09/2019 &amp; 151/06/2020) · Not legal or medical advice
          </p>
        </div>
      </footer>

      {/* Desktop quick launcher (hidden on mobile where Assistant is in the top bar) */}
      {!chatOpen && (
        <button
          type="button"
          onClick={() => handleOpenAssistant()}
          aria-label="Open ClaimKavach Assistant"
          className="fixed bottom-5 right-5 z-40 hidden md:inline-flex items-center gap-2 rounded-lg bg-blue-900 px-4 py-2.5 text-xs font-semibold text-white shadow-lg transition-colors hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-900 focus-visible:ring-offset-2 whitespace-nowrap"
        >
          <MessageSquare className="h-4 w-4" aria-hidden="true" />
          Claim Assistant
        </button>
      )}

      <IrdaiRulesModal isOpen={rulesModalOpen} onClose={() => setRulesModalOpen(false)} />

      <ClaimChatDrawer
        isOpen={chatOpen}
        claimContext={chatClaimContext}
        pendingPrompt={pendingChatPrompt}
        onConsumePendingPrompt={() => setPendingChatPrompt(null)}
        onClose={() => setChatOpen(false)}
      />
    </div>
  );
}

