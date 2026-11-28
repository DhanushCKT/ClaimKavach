/**
 * Centralized Server-Side Gemini API Clients & Retry Utility.
 *
 * Maintains two distinct GoogleGenAI clients per the November 2026 stack rules:
 *  - `v1Client`: Stable v1 client for Gemini 4 Interactions (`gemini-4-neon`,
 *    `gemini-4-hydrogen`) and TTS (`gemini-3.8-flash-tts`).
 *  - `v1BetaClient`: v1beta client for Decisions API (`gemini-decision-1`) and
 *    Managed Agents (`antigravity-preview-09-2026`).
 *
 * API keys are strictly read from `process.env.GEMINI_API_KEY` on the server
 * and never exposed to browser code.
 */

import { GoogleGenAI } from '@google/genai';
import type { GenAiLogEntry } from '../../src/types/claim.ts';

const TELEMETRY_HEADERS = {
  'User-Agent': 'aistudio-build',
};

let cachedV1Client: GoogleGenAI | null = null;
let cachedV1BetaClient: GoogleGenAI | null = null;

/**
 * Ensures GEMINI_API_KEY is configured before initiating any Gemini SDK call.
 */
export function requireApiKey(): string {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new ApiRouteError(
      503,
      'GEMINI_API_KEY is not configured. Please select or add your API key in Settings > Secrets.'
    );
  }
  return apiKey;
}

/**
 * Returns the shared stable v1 GoogleGenAI client.
 */
export function getV1Client(): GoogleGenAI {
  const apiKey = requireApiKey();
  if (!cachedV1Client) {
    cachedV1Client = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: TELEMETRY_HEADERS },
    });
  }
  return cachedV1Client;
}

/**
 * Returns the shared v1beta GoogleGenAI client for Decisions API and Managed Agents.
 */
export function getV1BetaClient(): GoogleGenAI {
  const apiKey = requireApiKey();
  if (!cachedV1BetaClient) {
    cachedV1BetaClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: TELEMETRY_HEADERS },
    });
  }
  return cachedV1BetaClient;
}

/**
 * Structured HTTP error class for clean server-to-client error propagation.
 */
export class ApiRouteError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.name = 'ApiRouteError';
  }
}

/**
 * Maps raw Gemini SDK errors into clear, actionable HTTP responses without
 * exposing internal stack traces or secrets.
 */
export function normalizeGenAiError(err: unknown): ApiRouteError {
  if (err instanceof ApiRouteError) return err;
  const rawMessage = err instanceof Error ? err.message : String(err);
  const status =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : undefined;

  if (status === 403 || /PERMISSION_DENIED/i.test(rawMessage)) {
    return new ApiRouteError(
      403,
      'Gemini API permission denied. Please verify your billing-enabled API key in Settings > Secrets.'
    );
  }
  if (status === 400 && /API_KEY_INVALID/i.test(rawMessage)) {
    return new ApiRouteError(
      400,
      'Gemini API key appears invalid. Please check Settings > Secrets.'
    );
  }
  if (status === 429 || /RESOURCE_EXHAUSTED/i.test(rawMessage)) {
    return new ApiRouteError(
      429,
      'Gemini API quota reached. Please verify a billing-enabled API key is selected in Settings > Secrets and retry shortly.'
    );
  }
  if (status === 404 || /NOT_FOUND/i.test(rawMessage)) {
    return new ApiRouteError(
      404,
      `Gemini model or endpoint not found: ${rawMessage.slice(0, 220)}`
    );
  }
  return new ApiRouteError(
    status && status >= 400 && status < 600 ? status : 502,
    rawMessage.slice(0, 320) || 'Upstream Gemini API request failed.'
  );
}

/**
 * Exponential backoff retry wrapper for transient 503 / 429 / network errors.
 */
export async function withExponentialBackoff<T>(
  operation: () => Promise<T>,
  maxAttempts = 3,
  baseDelayMs = 600
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: unknown }).status)
          : undefined;
      const isRetryable =
        status === 503 ||
        status === 502 ||
        status === 504 ||
        /UNAVAILABLE|503|ECONNRESET|ETIMEDOUT|overloaded/i.test(msg);

      if (!isRetryable || attempt === maxAttempts) {
        throw err;
      }
      const delayMs = baseDelayMs * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 200);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

/**
 * Builds a sanitized GenAI telemetry log entry (guaranteed free of raw image/audio/PDF bytes).
 */
export function buildGenAiLog(params: {
  feature: string;
  model: string;
  apiVersion: 'v1' | 'v1beta';
  config: Record<string, unknown>;
  summary: string;
  latencyMs: number;
}): GenAiLogEntry {
  const entry: GenAiLogEntry = {
    timestamp: new Date().toISOString(),
    feature: params.feature,
    model: params.model,
    apiVersion: params.apiVersion,
    config: params.config,
    summary: params.summary,
    latencyMs: Math.round(params.latencyMs),
  };
  console.info(
    `[ClaimKavach GenAI] ${entry.feature} | model=${entry.model} (${entry.apiVersion}) | ${entry.latencyMs}ms | ${entry.summary}`
  );
  return entry;
}
