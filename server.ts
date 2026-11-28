/**
 * ClaimKavach Full-Stack Express Server (Port 3000).
 *
 * Serves all server-side Gemini API endpoints (`/api/*`) using strict input
 * validation and server-only `process.env.GEMINI_API_KEY`, plus Vite dev
 * middleware in development and static `dist` assets in production.
 */

import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { runDeterministicIrdaiAudit } from './src/engine/irdaiAuditEngine.ts';
import type {
  AuditReport,
  ExtractedClaimBundle,
  SupportedLanguage,
} from './src/types/claim.ts';
import { ApiRouteError, normalizeGenAiError } from './server/config/genaiClients.ts';
import { getAnanyaDemoPack, getBlurryDemoReceipt } from './server/demo/demoPack.ts';
import {
  getDisputeKitJobStatus,
  startDisputeKitJob,
} from './server/features/disputeKitSandbox.ts';
import { extractClaimBundle, type ExtractionDocInput } from './server/features/docExtractor.ts';
import {
  generateAuditExcelBuffer,
  generateDisputePdfBuffer,
} from './server/features/exportGenerators.ts';
import {
  triageAllDocuments,
  type IncomingTriageFile,
} from './server/features/triageGate.ts';
import { generateVernacularBrief } from './server/features/vernacularBrief.ts';
import { synthesizeBriefWav } from './server/features/voiceExplainer.ts';
import { streamClaimChatReply, validateChatPayload } from './server/features/claimChat.ts';

const ALLOWED_UPLOAD_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const ALLOWED_LANGUAGES = new Set<SupportedLanguage>([
  'en-IN',
  'hi-IN',
  'mr-IN',
  'ta-IN',
  'te-IN',
  'kn-IN',
]);

function validateFilesPayload(files: unknown): IncomingTriageFile[] {
  if (!Array.isArray(files) || files.length === 0 || files.length > 8) {
    throw new ApiRouteError(400, 'Please provide between 1 and 8 documents.');
  }
  return files.map((raw, idx) => {
    const f = raw as Record<string, unknown>;
    const filename = typeof f.filename === 'string' ? f.filename.slice(0, 140) : `doc_${idx + 1}`;
    const mimeType = typeof f.mime_type === 'string' ? f.mime_type.toLowerCase() : '';
    const base64Data = typeof f.base64_data === 'string' ? f.base64_data : '';
    if (!ALLOWED_UPLOAD_MIMES.has(mimeType)) {
      throw new ApiRouteError(
        400,
        `Unsupported file type "${mimeType}" for ${filename}. Upload PDF, JPEG, PNG, or WebP files.`
      );
    }
    if (!base64Data || base64Data.length > 25 * 1024 * 1024) {
      throw new ApiRouteError(400, `File ${filename} is empty or exceeds the 18 MB upload limit.`);
    }
    return {
      id: typeof f.id === 'string' ? f.id.slice(0, 64) : `file-${idx + 1}`,
      filename,
      mime_type: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType,
      size_bytes: Number(f.size_bytes) || Math.floor((base64Data.length * 3) / 4),
      base64_data: base64Data,
    };
  });
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  // Basic security headers safe for iframe preview
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'claim-kavach' });
  });

  // Demo pack loaders (serve real PDFs and blurry receipt JPEG — never mock AI outputs)
  app.get('/api/demo/ananya-pack', async (_req, res, next) => {
    try {
      const files = await getAnanyaDemoPack();
      res.json({ files });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/demo/blurry-receipt', (_req, res, next) => {
    try {
      const file = getBlurryDemoReceipt();
      res.json({ file });
    } catch (err) {
      next(err);
    }
  });

  // Step 1: Parallel Input Triage via gemini-decision-1 (v1beta Decisions API)
  app.post('/api/triage', async (req, res, next) => {
    try {
      const validated = validateFilesPayload(req.body?.files);
      const { results, logs } = await triageAllDocuments(validated);
      res.json({ results, genaiLogs: logs });
    } catch (err) {
      next(err);
    }
  });

  // Step 2 + 3: Cross-Doc Structured Extraction (gemini-4-neon, v1) + Deterministic IRDAI Audit
  app.post('/api/extract', async (req, res, next) => {
    try {
      const validated = validateFilesPayload(req.body?.files);
      const docsWithRole: ExtractionDocInput[] = validated.map((v, idx) => {
        const raw = (req.body?.files?.[idx] ?? {}) as Record<string, unknown>;
        return {
          ...v,
          doc_type: typeof raw.doc_type === 'string' ? raw.doc_type : undefined,
        };
      });
      const { bundle, log } = await extractClaimBundle(docsWithRole);
      const auditReport = runDeterministicIrdaiAudit(bundle);
      res.json({ bundle, auditReport, genaiLogs: [log] });
    } catch (err) {
      next(err);
    }
  });

  // Step 3 (Live Re-Audit endpoint for server-side verification parity)
  app.post('/api/audit', (req, res, next) => {
    try {
      const bundle = req.body?.bundle as ExtractedClaimBundle | undefined;
      if (!bundle || !bundle.policy || !Array.isArray(bundle.line_items)) {
        throw new ApiRouteError(400, 'Valid claim bundle is required.');
      }
      const auditReport = runDeterministicIrdaiAudit(bundle);
      res.json({ auditReport });
    } catch (err) {
      next(err);
    }
  });

  // Step 5a + 5b: Stateless Vernacular Brief (gemini-4-hydrogen, v1) + Compliance Gate (gemini-decision-1, v1beta)
  app.post('/api/brief', async (req, res, next) => {
    try {
      const confirmedBundle = req.body?.confirmedBundle as ExtractedClaimBundle | undefined;
      const language = req.body?.language as SupportedLanguage;
      if (!confirmedBundle || !confirmedBundle.policy) {
        throw new ApiRouteError(400, 'Confirmed claim bundle is required before generating a brief.');
      }
      if (!ALLOWED_LANGUAGES.has(language)) {
        throw new ApiRouteError(400, 'Unsupported language requested.');
      }
      // Always re-run deterministic audit server-side so brief facts are 100% authoritative
      const auditReport = runDeterministicIrdaiAudit(confirmedBundle);
      const { brief, logs } = await generateVernacularBrief({
        confirmedBundle,
        auditReport,
        language,
      });
      res.json({ brief, auditReport, genaiLogs: logs });
    } catch (err) {
      next(err);
    }
  });

  // Step 6: Studio Regional Voice Playback (gemini-3.8-flash-tts, v1)
  app.post('/api/tts', async (req, res, next) => {
    try {
      const scriptText = typeof req.body?.scriptText === 'string' ? req.body.scriptText : '';
      const language = (req.body?.language as SupportedLanguage) || 'en-IN';
      if (!ALLOWED_LANGUAGES.has(language)) {
        throw new ApiRouteError(400, 'Unsupported TTS language.');
      }
      const { wavBuffer, cached, log } = await synthesizeBriefWav({
        scriptText,
        language,
      });
      res.json({
        audio_base64: wavBuffer.toString('base64'),
        mime_type: 'audio/wav',
        cached,
        genaiLogs: [log],
      });
    } catch (err) {
      next(err);
    }
  });

  // Step 7: Async Antigravity Sandbox Dispute Evidence Kit (v1beta, background=true)
  app.post('/api/dispute-kit/start', async (req, res, next) => {
    try {
      const confirmedBundle = req.body?.confirmedBundle as ExtractedClaimBundle | undefined;
      if (!confirmedBundle || !confirmedBundle.policy) {
        throw new ApiRouteError(400, 'Confirmed claim bundle is required to launch Dispute Kit.');
      }
      const auditReport: AuditReport = runDeterministicIrdaiAudit(confirmedBundle);
      const { job, log } = await startDisputeKitJob({ confirmedBundle, auditReport });
      res.json({ job, genaiLogs: [log] });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/dispute-kit/:interactionId', async (req, res, next) => {
    try {
      const interactionId = String(req.params.interactionId || '').trim();
      if (!interactionId || interactionId.length > 160 || !/^[A-Za-z0-9_/-]+$/.test(interactionId)) {
        throw new ApiRouteError(400, 'Invalid interaction ID.');
      }
      const { job, log } = await getDisputeKitJobStatus(interactionId);
      res.json({ job, genaiLogs: [log] });
    } catch (err) {
      next(err);
    }
  });

  // Instant Deterministic Downloads: Formula-Backed Excel (.xlsx) & Dispute Summary (.pdf)
  app.post('/api/export/excel', async (req, res, next) => {
    try {
      const confirmedBundle = req.body?.confirmedBundle as ExtractedClaimBundle | undefined;
      if (!confirmedBundle || !confirmedBundle.policy) {
        throw new ApiRouteError(400, 'Confirmed claim bundle is required for Excel export.');
      }
      const auditReport = runDeterministicIrdaiAudit(confirmedBundle);
      const xlsxBuffer = await generateAuditExcelBuffer(confirmedBundle, auditReport);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="ClaimKavach_IRDAI_Audit_Workbook.xlsx"'
      );
      res.send(xlsxBuffer);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/export/pdf', async (req, res, next) => {
    try {
      const confirmedBundle = req.body?.confirmedBundle as ExtractedClaimBundle | undefined;
      if (!confirmedBundle || !confirmedBundle.policy) {
        throw new ApiRouteError(400, 'Confirmed claim bundle is required for PDF export.');
      }
      const auditReport = runDeterministicIrdaiAudit(confirmedBundle);
      const pdfBuffer = await generateDisputePdfBuffer(confirmedBundle, auditReport);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="ClaimKavach_Dispute_Summary.pdf"'
      );
      res.send(pdfBuffer);
    } catch (err) {
      next(err);
    }
  });

  // Multi-Turn Streaming Gemini Claim Assistant (SSE over v1 ai.chats.create)
  app.post('/api/chat', async (req, res, next) => {
    let parsed;
    try {
      parsed = validateChatPayload(req.body);
    } catch (err) {
      next(err);
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let closed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        closed = true;
      }
    });

    const writeEvent = (event: string, payload: unknown) => {
      if (closed || res.writableEnded) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const { ttftMs, latencyMs, log } = await streamClaimChatReply({
        turns: parsed.turns,
        mode: parsed.mode,
        claimContext: parsed.claimContext,
        onChunk: (delta) => {
          writeEvent('chunk', { text: delta });
        },
      });
      writeEvent('done', { ttftMs, latencyMs, genaiLogs: [log] });
      if (!res.writableEnded) res.end();
    } catch (err) {
      const normalized = normalizeGenAiError(err);
      writeEvent('error', { error: normalized.message, statusCode: normalized.statusCode });
      if (!res.writableEnded) res.end();
    }
  });

  // Centralized API Error Handler
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const normalized = normalizeGenAiError(err);
    res.status(normalized.statusCode).json({
      error: normalized.message,
      statusCode: normalized.statusCode,
    });
  });

  const isProd =
    process.env.NODE_ENV === 'production' || process.env.npm_lifecycle_event === 'start';
  const distPath = path.resolve(process.cwd(), 'dist');

  if (isProd && fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.info(`ClaimKavach server listening on http://localhost:${port}`);
  });
}

createApp().catch((err) => {
  console.error('Failed to start ClaimKavach server:', err);
  process.exit(1);
});
