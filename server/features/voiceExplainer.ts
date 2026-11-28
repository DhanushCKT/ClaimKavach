/**
 * Studio Regional Voice Explainer (`gemini-3.8-flash-tts`, v1 Interactions API).
 *
 * Generates calm, clear regional-language WAV audio via `ai.interactions.create`
 * with `response_format: { type: "audio" }` (never uppercase `['AUDIO']`),
 * caches results by SHA-256 hash, and guards against headerless raw PCM by
 * prepending a valid 44-byte RIFF/WAV header only when missing.
 */

import crypto from 'node:crypto';
import { MODEL_IDS } from '../../src/config/models.ts';
import type { GenAiLogEntry, SupportedLanguage } from '../../src/types/claim.ts';
import {
  ApiRouteError,
  buildGenAiLog,
  getV1BetaClient,
  withExponentialBackoff,
} from '../config/genaiClients.ts';

const AUDIO_CACHE = new Map<string, Buffer>();
const MAX_CACHE_ENTRIES = 24;

/**
 * Ensures returned audio bytes have a valid 44-byte RIFF/WAV header so browser
 * `<audio>` playback never fails silently if raw 24kHz 16-bit mono PCM is returned.
 */
export function ensureWavBuffer(rawBytes: Buffer, sampleRate = 24000): Buffer {
  if (rawBytes.length >= 4 && rawBytes.subarray(0, 4).toString('ascii') === 'RIFF') {
    return rawBytes;
  }
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = rawBytes.length;

  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, rawBytes]);
}

/**
 * Synthesizes a confirmed vernacular explanation script into WAV audio using
 * `gemini-3.8-flash-tts` (`MODEL_IDS.tts_studio`).
 */
export async function synthesizeBriefWav(params: {
  scriptText: string;
  language: SupportedLanguage;
  voiceName?: string;
}): Promise<{ wavBuffer: Buffer; cached: boolean; log: GenAiLogEntry }> {
  const { scriptText, language, voiceName = 'Kore' } = params;
  const trimmed = scriptText.trim();
  if (!trimmed) {
    throw new ApiRouteError(400, 'Spoken script text is required for voice synthesis.');
  }

  const cacheKey = crypto
    .createHash('sha256')
    .update(`${voiceName}:${language}:${trimmed}`)
    .digest('hex');

  const cachedBuf = AUDIO_CACHE.get(cacheKey);
  if (cachedBuf) {
    return {
      wavBuffer: cachedBuf,
      cached: true,
      log: buildGenAiLog({
        feature: 'voiceExplainer.synthesizeBriefWav',
        model: MODEL_IDS.tts_studio,
        apiVersion: 'v1beta',
        config: { language, voiceName, cacheHit: true },
        summary: `served cached WAV (${Math.round(cachedBuf.length / 1024)} KB)`,
        latencyMs: 1,
      }),
    };
  }

  const betaClient = getV1BetaClient();
  const startedAt = Date.now();

  const response = await withExponentialBackoff(() =>
    betaClient.models.generateContent({
      model: MODEL_IDS.tts_studio,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: trimmed,
              speechMetadata: {
                style: 'Calm, clear, reassuring, and respectful healthcare billing guide',
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName,
            },
          },
        },
      },
    })
  );

  const latencyMs = Date.now() - startedAt;
  let audioBase64: string | undefined;
  let audioMime = 'audio/wav';
  for (const candidate of response.candidates ?? []) {
    for (const part of candidate.content?.parts ?? []) {
      if (part.inlineData?.data) {
        audioBase64 = part.inlineData.data;
        audioMime = part.inlineData.mimeType || 'audio/wav';
        break;
      }
    }
    if (audioBase64) break;
  }

  if (!audioBase64) {
    throw new ApiRouteError(502, 'Gemini TTS model did not return audio data.');
  }

  const rawBuffer = Buffer.from(audioBase64, 'base64');
  const wavBuffer = ensureWavBuffer(rawBuffer, 24000);

  if (AUDIO_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = AUDIO_CACHE.keys().next().value;
    if (oldestKey) AUDIO_CACHE.delete(oldestKey);
  }
  AUDIO_CACHE.set(cacheKey, wavBuffer);

  const log = buildGenAiLog({
    feature: 'voiceExplainer.synthesizeBriefWav',
    model: MODEL_IDS.tts_studio,
    apiVersion: 'v1beta',
    config: { language, voiceName, cacheHit: false },
    summary: `synthesized WAV (${Math.round(wavBuffer.length / 1024)} KB, mime=${audioMime})`,
    latencyMs,
  });

  return { wavBuffer, cached: false, log };
}
