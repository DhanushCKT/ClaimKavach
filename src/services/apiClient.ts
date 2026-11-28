/**
 * Frontend API Client & Sanitized Browser Console GenAI Telemetry Logger.
 *
 * All Gemini API calls execute strictly on the server (`/api/*`). This client
 * forwards requests, propagates structured server errors without ever mocking
 * responses, and logs sanitized GenAI call metadata (model, apiVersion, config,
 * latency, summary — zero raw bytes) to the browser console.
 */

import type {
  AuditReport,
  ChatClaimContext,
  ChatMode,
  DisputeKitStatus,
  ExtractedClaimBundle,
  GenAiLogEntry,
  SupportedLanguage,
  TriageFileResult,
  UploadedDocPayload,
  VernacularBriefResult,
} from '../types/claim';

/**
 * Emits sanitized GenAI API call metadata to the browser console (zero raw bytes).
 */
export function logGenAiCallsToBrowser(logs?: GenAiLogEntry[]): void {
  if (!Array.isArray(logs) || logs.length === 0) return;
  for (const entry of logs) {
    console.info('[ClaimKavach GenAI]', {
      feature: entry.feature,
      model: entry.model,
      apiVersion: entry.apiVersion,
      latencyMs: entry.latencyMs,
      config: entry.config,
      summary: entry.summary,
      timestamp: entry.timestamp,
    });
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string;
    genaiLogs?: GenAiLogEntry[];
  };
  if (data && Array.isArray(data.genaiLogs)) {
    logGenAiCallsToBrowser(data.genaiLogs);
  }
  if (!res.ok) {
    throw new Error(data?.error || `Request failed with status ${res.status}`);
  }
  return data;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string;
    genaiLogs?: GenAiLogEntry[];
  };
  if (data && Array.isArray(data.genaiLogs)) {
    logGenAiCallsToBrowser(data.genaiLogs);
  }
  if (!res.ok) {
    throw new Error(data?.error || `Request failed with status ${res.status}`);
  }
  return data;
}

/** Fetches Ananya's realistic 3-PDF demo pack from the server. */
export async function fetchAnanyaDemoPack(): Promise<UploadedDocPayload[]> {
  const data = await getJson<{ files: UploadedDocPayload[] }>('/api/demo/ananya-pack');
  return data.files;
}

/** Fetches the real blurry receipt JPEG for 200ms triage rejection demo. */
export async function fetchBlurryDemoReceipt(): Promise<UploadedDocPayload> {
  const data = await getJson<{ file: UploadedDocPayload }>('/api/demo/blurry-receipt');
  return data.file;
}

/** Calls Step 1 parallel triage (`gemini-decision-1`, v1beta). */
export async function runParallelTriage(
  files: UploadedDocPayload[]
): Promise<{ results: TriageFileResult[]; genaiLogs: GenAiLogEntry[] }> {
  return postJson('/api/triage', {
    files: files.map((f) => ({
      id: f.id,
      filename: f.filename,
      mime_type: f.mime_type,
      size_bytes: f.size_bytes,
      base64_data: f.base64_data,
    })),
  });
}

/** Triages a single file immediately so UI cards resolve progressively without waiting on slower files. */
export async function runSingleFileTriage(
  file: UploadedDocPayload
): Promise<{ result: TriageFileResult; genaiLogs: GenAiLogEntry[] }> {
  const res = await runParallelTriage([file]);
  const first = res.results[0];
  if (!first) {
    throw new Error(`No triage result returned for ${file.filename}.`);
  }
  return { result: first, genaiLogs: res.genaiLogs };
}

/** Calls Step 2+3 cross-doc extraction (`gemini-4-neon`, v1) + deterministic IRDAI audit. */
export async function runCrossDocExtraction(
  files: UploadedDocPayload[]
): Promise<{
  bundle: ExtractedClaimBundle;
  auditReport: AuditReport;
  genaiLogs: GenAiLogEntry[];
}> {
  return postJson('/api/extract', {
    files: files.map((f) => ({
      id: f.id,
      filename: f.filename,
      mime_type: f.mime_type,
      size_bytes: f.size_bytes,
      base64_data: f.base64_data,
      doc_type: f.triage?.doc_type,
    })),
  });
}

/** Calls Step 5a+5b stateless vernacular brief (`gemini-4-hydrogen`) + compliance check (`gemini-decision-1`). */
export async function fetchVernacularBrief(
  confirmedBundle: ExtractedClaimBundle,
  language: SupportedLanguage
): Promise<{
  brief: VernacularBriefResult;
  auditReport: AuditReport;
  genaiLogs: GenAiLogEntry[];
}> {
  return postJson('/api/brief', { confirmedBundle, language });
}

/** Calls Step 6 regional WAV audio synthesis (`gemini-3.8-flash-tts`). */
export async function synthesizeVoiceAudio(
  scriptText: string,
  language: SupportedLanguage
): Promise<{
  audio_base64: string;
  mime_type: string;
  cached: boolean;
  genaiLogs: GenAiLogEntry[];
}> {
  return postJson('/api/tts', { scriptText, language });
}

/** Launches Step 7 async Antigravity sandbox Dispute Kit (`antigravity-preview-09-2026`, background=true). */
export async function startDisputeKitSandbox(
  confirmedBundle: ExtractedClaimBundle
): Promise<{ job: DisputeKitStatus; genaiLogs: GenAiLogEntry[] }> {
  return postJson('/api/dispute-kit/start', { confirmedBundle });
}

/** Polls Step 7 async Antigravity sandbox status and proof-of-work steps. */
export async function pollDisputeKitSandbox(
  interactionId: string
): Promise<{ job: DisputeKitStatus; genaiLogs: GenAiLogEntry[] }> {
  return getJson(`/api/dispute-kit/${encodeURIComponent(interactionId)}`);
}

/** Downloads the deterministic formula-backed `.xlsx` or formal Dispute `.pdf`. */
export async function downloadDeterministicArtifact(
  kind: 'excel' | 'pdf',
  confirmedBundle: ExtractedClaimBundle
): Promise<void> {
  const endpoint = kind === 'excel' ? '/api/export/excel' : '/api/export/pdf';
  const filename =
    kind === 'excel'
      ? 'ClaimKavach_IRDAI_Audit_Workbook.xlsx'
      : 'ClaimKavach_Dispute_Summary.pdf';

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirmedBundle }),
  });

  if (!res.ok) {
    const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errPayload.error || `Failed to generate ${kind.toUpperCase()} export.`);
  }

  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 4000);
}

/**
 * Streams a multi-turn Gemini Claim Assistant response token-by-token via SSE (`/api/chat`).
 */
export async function streamClaimChat(params: {
  messages: Array<{ role: 'user' | 'model'; text: string }>;
  mode: ChatMode;
  claimContext: ChatClaimContext | null;
  signal?: AbortSignal;
  onChunk: (delta: string) => void;
}): Promise<{ ttftMs: number; latencyMs: number; model?: string }> {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: params.messages,
      mode: params.mode,
      claimContext: params.claimContext,
    }),
    signal: params.signal,
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Chat request failed with status ${res.status}`);
  }

  if (!res.body) {
    throw new Error('Streaming response body is unavailable.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let ttftMs = 0;
  let latencyMs = 0;
  let model: string | undefined;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let boundary = buffer.indexOf('\n\n');
    while (boundary !== -1) {
      const rawEvent = buffer.slice(0, boundary).trim();
      buffer = buffer.slice(boundary + 2);
      boundary = buffer.indexOf('\n\n');

      if (!rawEvent) continue;
      let eventName = 'message';
      let dataStr = '';
      for (const line of rawEvent.split('\n')) {
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataStr += line.slice(5).trim();
        }
      }
      if (!dataStr) continue;

      const payload = JSON.parse(dataStr) as {
        text?: string;
        error?: string;
        ttftMs?: number;
        latencyMs?: number;
        genaiLogs?: GenAiLogEntry[];
      };

      if (eventName === 'chunk' && typeof payload.text === 'string') {
        params.onChunk(payload.text);
      } else if (eventName === 'error') {
        throw new Error(payload.error || 'Claim Assistant encountered an error.');
      } else if (eventName === 'done') {
        ttftMs = payload.ttftMs ?? 0;
        latencyMs = payload.latencyMs ?? 0;
        if (Array.isArray(payload.genaiLogs)) {
          logGenAiCallsToBrowser(payload.genaiLogs);
          model = payload.genaiLogs[0]?.model;
        }
      }
    }
  }

  return { ttftMs, latencyMs, model };
}

