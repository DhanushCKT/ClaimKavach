/**
 * Centralized Gemini 4 (November 2026 Stack) Model Registry for ClaimKavach.
 *
 * ALL Gemini model and agent IDs live exclusively in this module.
 * Never hardcode model strings anywhere else in the server or frontend.
 */

export const MODEL_IDS = {
  /** Complex multi-document extraction across 80-page policy PDF + itemized bill + TPA sheet (v1). */
  frontier_fast: 'gemini-4-neon',

  /** Fast vernacular family brief translation & plain-language action guidance (v1). */
  fast_workhorse: 'gemini-4-hydrogen',

  /** Fast calibrated legibility/routing triage & output compliance verification (v1beta Decisions API). */
  decisions: 'gemini-decision-1',

  /** Google-hosted remote Linux sandbox verification & formal dispute letter drafting (v1beta Managed Agents). */
  antigravity_agent: 'antigravity-preview-09-2026',

  /** Studio-grade regional Indian language voice synthesis (v1 Interactions TTS). */
  tts_studio: 'gemini-3.8-flash-tts',
} as const;

export type ModelRegistryKey = keyof typeof MODEL_IDS;
export type VerifiedModelId = (typeof MODEL_IDS)[ModelRegistryKey];
