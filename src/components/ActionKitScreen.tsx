/**
 * Screen 3: Unlocked Action Kit, Vernacular Regional Audio & Async Dispute Kit.
 *
 * Accessible ONLY after explicit policyholder confirmation on Screen 2.
 * Features:
 *  - Split "Ask Hospital Billing Desk" vs "Dispute with TPA / Insurer" breakdown
 *  - Instant local deterministic downloads: Formula-backed `.xlsx` & Dispute `.pdf`
 *  - Stateless Vernacular Family Brief (`gemini-4-hydrogen`) + Compliance Gate (`gemini-decision-1`)
 *  - Studio Regional Voice Audio (`gemini-3.8-flash-tts`) in 6 Indian languages
 *  - Non-blocking Async Sandbox Dispute Kit (`antigravity-preview-09-2026`, `background=true`)
 *    with live chronological proof-of-work steps and copyable Hospital/TPA escalation letters.
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  MessageSquare,
  Play,
  Terminal,
  Volume2,
} from 'lucide-react';
import { formatInr } from '../engine/irdaiAuditEngine';
import {
  downloadDeterministicArtifact,
  fetchVernacularBrief,
  pollDisputeKitSandbox,
  startDisputeKitSandbox,
  synthesizeVoiceAudio,
} from '../services/apiClient';
import type {
  AuditReport,
  DisputeKitStatus,
  ExtractedClaimBundle,
  SupportedLanguage,
  VernacularBriefResult,
} from '../types/claim';
import { SafetyBanner } from './SafetyBanner';

interface ActionKitScreenProps {
  confirmedBundle: ExtractedClaimBundle;
  auditReport: AuditReport;
  onBackToVerify: () => void;
  onAskAssistant: (prompt?: string) => void;
}

const LANGUAGES: Array<{ code: SupportedLanguage; label: string }> = [
  { code: 'en-IN', label: 'English' },
  { code: 'hi-IN', label: 'हिन्दी Hindi' },
  { code: 'mr-IN', label: 'मराठी Marathi' },
  { code: 'ta-IN', label: 'தமிழ் Tamil' },
  { code: 'te-IN', label: 'తెలుగు Telugu' },
  { code: 'kn-IN', label: 'ಕನ್ನಡ Kannada' },
];

export const ActionKitScreen: React.FC<ActionKitScreenProps> = ({
  confirmedBundle,
  auditReport,
  onBackToVerify,
  onAskAssistant,
}) => {
  const [selectedLang, setSelectedLang] = useState<SupportedLanguage>('hi-IN');
  const [briefByLang, setBriefByLang] = useState<Partial<Record<SupportedLanguage, VernacularBriefResult>>>({});
  const [isLoadingBrief, setIsLoadingBrief] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);

  const [audioUrlByLang, setAudioUrlByLang] = useState<Partial<Record<SupportedLanguage, string>>>({});
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [audioError, setAudioError] = useState<string | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  const [downloadingKind, setDownloadingKind] = useState<'excel' | 'pdf' | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const [disputeJob, setDisputeJob] = useState<DisputeKitStatus | null>(null);
  const [isStartingSandbox, setIsStartingSandbox] = useState(false);
  const [sandboxError, setSandboxError] = useState<string | null>(null);
  const [activeLetterTab, setActiveLetterTab] = useState<'hospital' | 'tpa' | 'log'>('hospital');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const currentBrief = briefByLang[selectedLang];
  const currentAudioUrl = audioUrlByLang[selectedLang];

  // Auto-prefetch default Hindi Regional Brief & Studio WAV on mount for instant voice playback
  useEffect(() => {
    let cancelled = false;
    if (briefByLang['hi-IN']) return;
    setIsLoadingBrief(true);
    setBriefError(null);
    fetchVernacularBrief(confirmedBundle, 'hi-IN')
      .then(({ brief }) => {
        if (cancelled) return;
        setBriefByLang((prev) => ({ ...prev, 'hi-IN': brief }));
        // Warm WAV audio in background so clicking "Play Regional Voice Guide" starts instantly
        synthesizeVoiceAudio(brief.spoken_script, 'hi-IN')
          .then(({ audio_base64, mime_type }) => {
            if (!cancelled && audio_base64) {
              const dataUrl = `data:${mime_type || 'audio/wav'};base64,${audio_base64}`;
              setAudioUrlByLang((prev) => ({ ...prev, 'hi-IN': dataUrl }));
            }
          })
          .catch(() => {
            // Silent background warm failure; user can still trigger explicitly via Play button
          });
      })
      .catch((err) => {
        if (!cancelled) {
          setBriefError(
            err instanceof Error ? err.message : 'Could not load regional brief automatically.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingBrief(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirmedBundle]);

  // Auto-poll Antigravity sandbox job while `in_progress`
  useEffect(() => {
    if (!disputeJob || disputeJob.status !== 'in_progress') return;
    const timer = window.setInterval(async () => {
      try {
        const { job } = await pollDisputeKitSandbox(disputeJob.interaction_id);
        setDisputeJob(job);
      } catch (err) {
        setSandboxError(err instanceof Error ? err.message : 'Failed to poll sandbox job.');
      }
    }, 3500);
    return () => window.clearInterval(timer);
  }, [disputeJob]);

  const handleGenerateBrief = async (lang: SupportedLanguage) => {
    setSelectedLang(lang);
    setBriefError(null);
    setAudioError(null);
    if (briefByLang[lang]) return;

    setIsLoadingBrief(true);
    try {
      const { brief } = await fetchVernacularBrief(confirmedBundle, lang);
      setBriefByLang((prev) => ({ ...prev, [lang]: brief }));
    } catch (err) {
      setBriefError(err instanceof Error ? err.message : 'Could not generate vernacular brief.');
    } finally {
      setIsLoadingBrief(false);
    }
  };

  const handlePlayAudio = async () => {
    setAudioError(null);
    let activeBrief = briefByLang[selectedLang];
    if (!activeBrief) {
      setIsLoadingBrief(true);
      try {
        const res = await fetchVernacularBrief(confirmedBundle, selectedLang);
        activeBrief = res.brief;
        setBriefByLang((prev) => ({ ...prev, [selectedLang]: res.brief }));
      } catch (err) {
        setBriefError(err instanceof Error ? err.message : 'Could not generate brief for voice playback.');
        setIsLoadingBrief(false);
        return;
      } finally {
        setIsLoadingBrief(false);
      }
    }

    if (audioUrlByLang[selectedLang]) {
      audioElRef.current?.play().catch(() => undefined);
      return;
    }

    setIsLoadingAudio(true);
    try {
      const { audio_base64, mime_type } = await synthesizeVoiceAudio(
        activeBrief.spoken_script,
        selectedLang
      );
      const dataUrl = `data:${mime_type || 'audio/wav'};base64,${audio_base64}`;
      setAudioUrlByLang((prev) => ({ ...prev, [selectedLang]: dataUrl }));
      setTimeout(() => {
        audioElRef.current?.play().catch(() => undefined);
      }, 120);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'Could not synthesize regional voice audio.');
    } finally {
      setIsLoadingAudio(false);
    }
  };

  const handleDownload = async (kind: 'excel' | 'pdf') => {
    setDownloadError(null);
    setDownloadingKind(kind);
    try {
      await downloadDeterministicArtifact(kind, confirmedBundle);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : `Failed to export ${kind.toUpperCase()}.`);
    } finally {
      setDownloadingKind(null);
    }
  };

  const handleStartSandbox = async () => {
    setSandboxError(null);
    setIsStartingSandbox(true);
    try {
      const { job } = await startDisputeKitSandbox(confirmedBundle);
      setDisputeJob(job);
    } catch (err) {
      setSandboxError(err instanceof Error ? err.message : 'Failed to start Dispute Evidence Kit sandbox.');
    } finally {
      setIsStartingSandbox(false);
    }
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Clipboard may be restricted in some headless previews
    }
  };

  const { summary } = auditReport;

  return (
    <div className="space-y-6">
      <SafetyBanner />

      {/* Top Confirmed Summary & Instant Deterministic Export Bar */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 lg:flex-row lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Policyholder Verified
              </span>
              <span aria-hidden="true">·</span>
              <span>{confirmedBundle.hospital_name}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{confirmedBundle.claim_number || 'Claim Audit'}</span>
            </div>
            <h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-slate-950">
              Confirmed Recovery Plan:{' '}
              <span className="font-mono tabular-nums text-emerald-700">
                {formatInr(summary.total_recoverable_inr)}
              </span>
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 xl:flex-nowrap">
            <button
              type="button"
              onClick={onBackToVerify}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Edit Figures
            </button>

            <button
              type="button"
              onClick={() => onAskAssistant()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-blue-900 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
              Ask Assistant
            </button>

            <button
              type="button"
              disabled={downloadingKind !== null}
              onClick={() => handleDownload('excel')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {downloadingKind === 'excel' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              )}
              Excel (.xlsx)
            </button>

            <button
              type="button"
              disabled={downloadingKind !== null}
              onClick={() => handleDownload('pdf')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {downloadingKind === 'pdf' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              Summary (.pdf)
            </button>
          </div>
        </div>

        {downloadError && (
          <p role="alert" className="mt-3 text-xs font-medium text-rose-700">
            {downloadError}
          </p>
        )}

        {/* Split Hospital vs TPA Action Columns */}
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Ask Hospital Billing Desk */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-5">
            <div className="flex items-baseline justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-950">
                  Ask Hospital Billing Desk
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Unbundled IRDAI Lists II–IV items &amp; invoice math
                </p>
              </div>
              <span className="font-mono text-xl font-bold tabular-nums text-rose-700">
                {formatInr(summary.hospital_challenge_inr)}
              </span>
            </div>

            {auditReport.hospital_findings.length === 0 ? (
              <p className="mt-4 text-xs text-slate-500">
                No hospital-side unbundled or arithmetic overcharges flagged.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-200">
                {auditReport.hospital_findings.map((f) => (
                  <li key={f.finding_id} className="py-3 first:pt-1 last:pb-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900">{f.item_description}</p>
                      <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                        {formatInr(f.hospital_recoverable_inr)}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500">{f.circular_ref}</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      {f.action_instruction}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Dispute with TPA / Insurer */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-5">
            <div className="flex items-baseline justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-950">
                  Dispute with TPA / Insurer
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Prohibited proportionate cuts, missed riders &amp; co-pay order
                </p>
              </div>
              <span className="font-mono text-xl font-bold tabular-nums text-blue-900">
                {formatInr(summary.tpa_challenge_inr)}
              </span>
            </div>

            {auditReport.tpa_findings.length === 0 ? (
              <p className="mt-4 text-xs text-slate-500">
                No TPA-side proportionate deduction or rider issues flagged.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-200">
                {auditReport.tpa_findings.map((f) => (
                  <li key={f.finding_id} className="py-3 first:pt-1 last:pb-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900">{f.item_description}</p>
                      <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                        {formatInr(f.tpa_recoverable_inr)}
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500">{f.circular_ref}</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      {f.action_instruction}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* Vernacular Family Brief & Regional Voice Player */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 lg:flex-row lg:items-center">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Regional Family Brief &amp; Voice Explanation
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Plain-language desk guidance grounded strictly in your confirmed figures, compliance-checked before playback.
            </p>
          </div>

          <button
            type="button"
            disabled={isLoadingBrief || isLoadingAudio}
            onClick={handlePlayAudio}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {isLoadingAudio || isLoadingBrief ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4" aria-hidden="true" />
            )}
            {currentAudioUrl ? 'Replay Voice Guide' : 'Play Regional Voice Guide'}
          </button>
        </div>

        {/* Language Segmented Switcher */}
        <div
          role="group"
          aria-label="Select explanation language"
          className="mt-4 flex flex-wrap items-center gap-1.5 rounded-lg bg-slate-100 p-1"
        >
          {LANGUAGES.map((lang) => (
            <button
              key={lang.code}
              type="button"
              onClick={() => handleGenerateBrief(lang.code)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                selectedLang === lang.code
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              {lang.label}
            </button>
          ))}
        </div>

        {briefError && (
          <p role="alert" className="mt-4 text-xs font-medium text-rose-700">
            {briefError}
          </p>
        )}
        {audioError && (
          <p role="alert" className="mt-3 text-xs font-medium text-rose-700">
            {audioError}
          </p>
        )}

        {/* Audio Player */}
        {currentAudioUrl && (
          <div className="mt-4 flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 whitespace-nowrap">
              <Volume2 className="h-4 w-4 text-blue-900" aria-hidden="true" />
              Studio WAV Audio ({selectedLang})
            </div>
            <audio
              ref={audioElRef}
              controls
              src={currentAudioUrl}
              className="h-9 w-full"
            />
          </div>
        )}

        {/* Brief Output — Clean Geometry-Matched Skeleton While Prefetching */}
        {isLoadingBrief && !currentBrief && (
          <div className="mt-5 space-y-3" aria-busy="true" aria-label="Loading regional brief">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-900" aria-hidden="true" />
              Preparing {selectedLang} family brief &amp; running compliance verification...
            </div>
            <div className="h-5 w-2/3 animate-pulse rounded bg-slate-200" />
            <div className="h-3.5 w-full animate-pulse rounded bg-slate-100" />
            <div className="h-3.5 w-5/6 animate-pulse rounded bg-slate-100" />
            <div className="grid grid-cols-1 gap-4 pt-2 md:grid-cols-2">
              <div className="h-20 animate-pulse rounded-lg bg-slate-100" />
              <div className="h-20 animate-pulse rounded-lg bg-slate-100" />
            </div>
          </div>
        )}

        {!isLoadingBrief && !currentBrief && !briefError && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-slate-300 bg-slate-50/50 px-4 py-5">
            <p className="text-sm text-slate-600">
              Choose a language above or click <strong>Generate Brief</strong> to read and listen to what to say at the billing desk.
            </p>
            <button
              type="button"
              onClick={() => handleGenerateBrief(selectedLang)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Generate Brief ({selectedLang})
            </button>
          </div>
        )}

        {currentBrief && (
          <div className="mt-5 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-display text-base font-semibold text-slate-950">
                {currentBrief.headline}
              </h3>
              <p className="text-xs text-slate-500">
                <span
                  className={`font-semibold ${
                    currentBrief.compliance.passed ? 'text-emerald-700' : 'text-amber-800'
                  }`}
                >
                  {currentBrief.compliance.passed
                    ? 'Compliance Gate Passed'
                    : 'Review Compliance Carefully'}
                </span>{' '}
                ·{' '}
                <span className="font-mono tabular-nums">
                  Grounded {Math.round(currentBrief.compliance.grounded_prob * 100)}%
                </span>{' '}
                ·{' '}
                <span className="font-mono tabular-nums">
                  Safe Tone {Math.round(currentBrief.compliance.safe_tone_prob * 100)}%
                </span>
              </p>
            </div>

            <div className="space-y-2 text-sm leading-relaxed text-slate-700">
              {currentBrief.summary_paragraphs.map((para, i) => (
                <p key={i}>{para}</p>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 md:grid-cols-2">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-900">What to Say at Hospital Desk</p>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(
                        'brief-hospital',
                        currentBrief.hospital_desk_talking_points.join('\n• ')
                      )
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900"
                  >
                    {copiedKey === 'brief-hospital' ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-slate-700">
                  {currentBrief.hospital_desk_talking_points.map((pt, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" aria-hidden="true" />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-900">What to Submit to TPA / Insurer</p>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy('brief-tpa', currentBrief.tpa_desk_talking_points.join('\n• '))
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900"
                  >
                    {copiedKey === 'brief-tpa' ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-slate-700">
                  {currentBrief.tpa_desk_talking_points.map((pt, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" aria-hidden="true" />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Async Dispute Evidence Kit (Antigravity Remote Sandbox) */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Evidence-Backed Dispute Letters &amp; Independent Audit Log
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Runs asynchronously without blocking downloads or audio — independently cross-checks sums and drafts formal Hospital &amp; TPA/Ombudsman emails.
            </p>
          </div>

          <button
            type="button"
            disabled={isStartingSandbox || disputeJob?.status === 'in_progress'}
            onClick={handleStartSandbox}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-blue-900 bg-white px-4 py-2.5 text-xs font-semibold text-blue-900 transition-colors hover:bg-blue-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {isStartingSandbox || disputeJob?.status === 'in_progress' ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Drafting &amp; Cross-Checking...
              </>
            ) : (
              <>
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                {disputeJob ? 'Regenerate Dispute Letters' : 'Generate Dispute Kit'}
              </>
            )}
          </button>
        </div>

        {sandboxError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
            <span>{sandboxError}</span>
          </div>
        )}

        {!disputeJob && !isStartingSandbox && (
          <p className="mt-4 text-sm text-slate-600">
            Click <strong>Generate Dispute Kit</strong> to launch independent math verification and generate polite, policy-clause-cited escalation letters ready to copy or email.
          </p>
        )}

        {disputeJob && (
          <div className="mt-5 space-y-5">
            {/* Live Proof-of-Work Steps Timeline */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                  <Terminal className="h-3.5 w-3.5 text-blue-900" aria-hidden="true" />
                  Verification Progress ·{' '}
                  <span className="font-mono uppercase">{disputeJob.status}</span>
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {disputeJob.steps.length} recorded steps
                </span>
              </div>

              {disputeJob.steps.length === 0 && disputeJob.status === 'in_progress' && (
                <p className="mt-2 text-xs text-slate-600">
                  Provisioning remote verification workspace and checking claim arithmetic...
                </p>
              )}

              {disputeJob.steps.length > 0 && (
                <ol className="mt-3 space-y-2 text-xs">
                  {disputeJob.steps.map((step) => (
                    <li key={step.index} className="border-t border-slate-200 pt-2 first:border-t-0 first:pt-0">
                      <p className="font-semibold text-slate-800">
                        {step.index}. {step.title}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] leading-relaxed text-slate-600 whitespace-pre-wrap">
                        {step.detail}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </div>

            {/* Completed Dispute Letters */}
            {disputeJob.status === 'completed' && (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                    {(
                      [
                        ['hospital', 'Hospital Desk Email'],
                        ['tpa', 'TPA / Grievance Email'],
                        ['log', 'Verification Log'],
                      ] as const
                    ).map(([tab, label]) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setActiveLetterTab(tab)}
                        className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          activeLetterTab === tab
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
                    onClick={() => {
                      const content =
                        activeLetterTab === 'hospital'
                          ? `Subject: ${disputeJob.hospital_email_subject || ''}\n\n${disputeJob.hospital_email_body || disputeJob.full_output}`
                          : activeLetterTab === 'tpa'
                            ? `Subject: ${disputeJob.tpa_email_subject || ''}\n\n${disputeJob.tpa_email_body || disputeJob.full_output}`
                            : disputeJob.verification_log || disputeJob.full_output;
                      handleCopy(activeLetterTab, content);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    {copiedKey === activeLetterTab ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Copy Text
                      </>
                    )}
                  </button>
                </div>

                <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4 text-xs leading-relaxed text-slate-800">
                  {activeLetterTab === 'hospital' && (
                    <div className="space-y-2">
                      {disputeJob.hospital_email_subject && (
                        <p className="font-semibold text-slate-950">
                          Subject: {disputeJob.hospital_email_subject}
                        </p>
                      )}
                      <pre className="font-sans whitespace-pre-wrap text-slate-700">
                        {disputeJob.hospital_email_body || disputeJob.full_output}
                      </pre>
                    </div>
                  )}

                  {activeLetterTab === 'tpa' && (
                    <div className="space-y-2">
                      {disputeJob.tpa_email_subject && (
                        <p className="font-semibold text-slate-950">
                          Subject: {disputeJob.tpa_email_subject}
                        </p>
                      )}
                      <pre className="font-sans whitespace-pre-wrap text-slate-700">
                        {disputeJob.tpa_email_body || disputeJob.full_output}
                      </pre>
                    </div>
                  )}

                  {activeLetterTab === 'log' && (
                    <pre className="font-mono text-[11px] whitespace-pre-wrap text-slate-700">
                      {disputeJob.verification_log || disputeJob.full_output}
                    </pre>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
