/**
 * Async Sandbox Dispute Evidence Kit (`antigravity-preview-09-2026`, v1beta).
 *
 * Launches a non-blocking Google-hosted Linux sandbox interaction (`background: true`)
 * that independently runs Python verification over the confirmed claim math and drafts
 * two formal, polite, policy-clause-cited dispute letters:
 *  (a) Hospital Billing Desk Unbundled Charge Review Request
 *  (b) TPA / Insurer Grievance Redressal Escalation Email
 *
 * Exposes live `interaction.steps` proof-of-work and safely combines ALL `model_output`
 * steps to avoid truncation from `interaction.output_text`.
 */

import { MODEL_IDS } from '../../src/config/models.ts';
import type {
  AuditReport,
  DisputeKitStatus,
  ExtractedClaimBundle,
  GenAiLogEntry,
  SandboxStepProof,
} from '../../src/types/claim.ts';
import {
  buildGenAiLog,
  getV1BetaClient,
  withExponentialBackoff,
} from '../config/genaiClients.ts';

/**
 * Starts an async Antigravity Managed Agent job on the v1beta client.
 */
export async function startDisputeKitJob(params: {
  confirmedBundle: ExtractedClaimBundle;
  auditReport: AuditReport;
}): Promise<{ job: DisputeKitStatus; log: GenAiLogEntry }> {
  const { confirmedBundle, auditReport } = params;
  const betaClient = getV1BetaClient();
  const startedAt = Date.now();

  const prompt = [
    'You are generating an evidence-backed Indian health insurance claim dispute package.',
    'Do NOT fabricate any policy clauses, circular numbers, or rupee figures. Use ONLY the verified JSON below.',
    '',
    'Confirmed Claim Data:',
    JSON.stringify(confirmedBundle, null, 2),
    '',
    'Deterministic IRDAI Audit Report:',
    JSON.stringify(auditReport, null, 2),
    '',
    'TASKS:',
    '1. Write and execute a short Python script inside your sandbox to independently cross-verify:',
    '   - Total billed sum, TPA approved amount, out-of-pocket gap,',
    '   - Room-rent proportionate ratio = 1 - (eligible / actual),',
    '   - Hospital challenge subtotal (IRDAI Circular IRDAI/HLT/REG/CIR/76/09/2019 Lists II/III/IV + arithmetic/duplicates),',
    '   - TPA challenge subtotal (IRDAI Circular IRDAI/HLT/REG/CIR/151/06/2020 Clauses 4 & 7 exempt categories + missed List I rider + co-pay order).',
    '2. Draft two concise, polite, ready-to-send emails (never guaranteeing legal outcomes):',
    '   (a) Hospital Billing Desk Review Request (framing List II/III/IV items politely under PPN / IRDAI Standardization Annexure I),',
    '   (b) TPA / Insurer Grievance Redressal Escalation (citing exact verbatim policy quotes and IRDAI circulars).',
    '3. In your FINAL response, output a single JSON block fenced with ```json ... ``` matching this exact shape:',
    '{',
    '  "verification_log": "Concise Python cross-check output showing every verified INR sum",',
    '  "hospital_email_subject": "Subject line for hospital billing desk",',
    '  "hospital_email_body": "Full polite email body with itemized rupee table",',
    '  "tpa_email_subject": "Subject line for TPA / Insurer grievance escalation",',
    '  "tpa_email_body": "Full polite email body citing policy clauses and IRDAI circulars"',
    '}',
  ].join('\n');

  const run = await withExponentialBackoff(() =>
    betaClient.interactions.create({
      agent: MODEL_IDS.antigravity_agent,
      environment: 'remote',
      background: true,
      agent_config: {
        type: 'antigravity',
        model: MODEL_IDS.fast_workhorse,
        max_total_tokens: '60000',
      },
      input: prompt,
    })
  );

  const latencyMs = Date.now() - startedAt;
  const job: DisputeKitStatus = {
    interaction_id: run.id,
    status: run.status || 'in_progress',
    steps: [],
    full_output: '',
  };

  const log = buildGenAiLog({
    feature: 'disputeKitSandbox.startDisputeKitJob',
    model: MODEL_IDS.antigravity_agent,
    apiVersion: 'v1beta',
    config: {
      environment: 'remote',
      background: true,
      agent_model: MODEL_IDS.fast_workhorse,
      max_total_tokens: '60000',
    },
    summary: `started async sandbox job id=${run.id} status=${job.status}`,
    latencyMs,
  });

  return { job, log };
}

/**
 * Safely parses structured JSON letters from combined agent model_output text.
 */
function parseStructuredKitJson(fullOutput: string): Partial<DisputeKitStatus> {
  const jsonMatch =
    fullOutput.match(/```json\s*([\s\S]*?)\s*```/i) ||
    fullOutput.match(/(\{[\s\S]*"hospital_email_body"[\s\S]*\})/);
  if (!jsonMatch?.[1]) return {};
  try {
    const cleaned = jsonMatch[1].replace(/,\s*([}\]])/g, '$1');
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    return {
      verification_log:
        typeof parsed.verification_log === 'string' ? parsed.verification_log : undefined,
      hospital_email_subject:
        typeof parsed.hospital_email_subject === 'string'
          ? parsed.hospital_email_subject
          : undefined,
      hospital_email_body:
        typeof parsed.hospital_email_body === 'string' ? parsed.hospital_email_body : undefined,
      tpa_email_subject:
        typeof parsed.tpa_email_subject === 'string' ? parsed.tpa_email_subject : undefined,
      tpa_email_body:
        typeof parsed.tpa_email_body === 'string' ? parsed.tpa_email_body : undefined,
    };
  } catch {
    return {};
  }
}

/**
 * Polls an existing Antigravity Managed Agent job and extracts chronological
 * proof-of-work steps plus combined output from ALL `model_output` steps.
 */
export async function getDisputeKitJobStatus(
  interactionId: string
): Promise<{ job: DisputeKitStatus; log: GenAiLogEntry }> {
  const betaClient = getV1BetaClient();
  const startedAt = Date.now();

  const interaction = await withExponentialBackoff(() =>
    betaClient.interactions.get(interactionId)
  );

  const latencyMs = Date.now() - startedAt;
  const rawSteps = (interaction.steps ?? []) as Array<Record<string, unknown>>;
  const proofSteps: SandboxStepProof[] = [];
  let fullOutput = '';

  rawSteps.forEach((step, idx) => {
    const stepType = String(step.type || 'unknown');
    if (stepType === 'thought') {
      const summaryArr = Array.isArray(step.summary)
        ? (step.summary as Array<{ text?: string }>)
        : [];
      const text = summaryArr.map((c) => c.text || '').join(' ').trim();
      if (text) {
        proofSteps.push({
          index: idx + 1,
          type: 'thought',
          title: 'Sandbox Reasoning',
          detail: text.slice(0, 280),
        });
      }
    } else if (stepType === 'code_execution_call') {
      const args = step.arguments as Record<string, unknown> | undefined;
      const code =
        typeof args?.code === 'string'
          ? args.code
          : typeof step.code === 'string'
            ? step.code
            : 'Executing Python verification script';
      proofSteps.push({
        index: idx + 1,
        type: 'code_execution_call',
        title: 'Python Cross-Verification',
        detail: code.slice(0, 220),
      });
    } else if (stepType === 'code_execution_result') {
      const rawResult = step.result;
      let resultText = '';
      if (typeof rawResult === 'string') {
        resultText = rawResult;
      } else if (Array.isArray(rawResult)) {
        resultText = (rawResult as Array<{ text?: string }>)
          .map((item) => item?.text || '')
          .join('\n');
      }
      proofSteps.push({
        index: idx + 1,
        type: 'code_execution_result',
        title: 'Python Sandbox Output',
        detail: resultText.trim().slice(0, 320) || 'Verification script executed.',
      });
    } else if (stepType === 'model_output') {
      const contentArr = Array.isArray(step.content)
        ? (step.content as Array<{ type?: string; text?: string }>)
        : [];
      const textParts = contentArr
        .filter((c) => c.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text as string)
        .join('');
      if (textParts) {
        fullOutput += (fullOutput ? '\n\n' : '') + textParts;
      }
    }
  });

  if (!fullOutput && interaction.output_text) {
    fullOutput = interaction.output_text;
  }

  const parsedFields = parseStructuredKitJson(fullOutput);
  const job: DisputeKitStatus = {
    interaction_id: interaction.id,
    status: interaction.status || 'in_progress',
    steps: proofSteps,
    full_output: fullOutput,
    ...parsedFields,
  };

  const log = buildGenAiLog({
    feature: 'disputeKitSandbox.getDisputeKitJobStatus',
    model: MODEL_IDS.antigravity_agent,
    apiVersion: 'v1beta',
    config: { interaction_id: interactionId },
    summary: `status=${job.status} steps=${proofSteps.length} output_chars=${fullOutput.length}`,
    latencyMs,
  });

  return { job, log };
}
