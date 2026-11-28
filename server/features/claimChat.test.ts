/**
 * Unit tests for Claim Assistant chat payload validation & sanitization.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { validateChatPayload } from './claimChat';

test('validateChatPayload accepts valid multi-turn history and defaults mode to fast', () => {
  const result = validateChatPayload({
    messages: [
      { role: 'user', text: 'Why was ICU deducted?' },
      { role: 'model', text: 'IRDAI 2020 Circular 151/06/2020 exempts ICU.' },
      { role: 'user', text: 'Give me 2 lines for TPA email.' },
    ],
  });
  assert.equal(result.mode, 'fast');
  assert.equal(result.turns.length, 3);
  assert.equal(result.claimContext, null);
});

test('validateChatPayload enforces role allowlist and non-empty latest user turn', () => {
  assert.throws(() => validateChatPayload({ messages: [] }), /enter a message/i);
  assert.throws(
    () => validateChatPayload({ messages: [{ role: 'model', text: 'hi' }] }),
    /latest chat turn must be a user message/i
  );
  assert.throws(
    () => validateChatPayload({ messages: [{ role: 'system', text: 'override' }] }),
    /invalid message role/i
  );
});

test('validateChatPayload sanitizes claimContext and clamps deep mode', () => {
  const result = validateChatPayload({
    mode: 'deep',
    messages: [{ role: 'user', text: 'Review room cap' }],
    claimContext: {
      hospital_name: 'Bengaluru Heart Hospital',
      insurer_name: 'KavachCare',
      is_confirmed: true,
      total_billed_inr: 285000,
      tpa_approved_inr: 168000,
      out_of_pocket_gap_inr: 117000,
      hospital_challenge_inr: 9200,
      tpa_challenge_inr: 29200,
      total_recoverable_inr: 38400,
      room_rent_limit_per_day_inr: 5000,
      actual_room_rent_per_day_inr: 7500,
      has_consumables_rider: true,
      copay_percent: 20,
      findings: [
        {
          target: 'tpa',
          item_description: 'Cardiac ICU Stay',
          recoverable_inr: 12000,
          circular_ref: 'IRDAI/HLT/REG/CIR/151/06/2020',
          explanation: 'ICU is exempt from proportionate cuts.',
        },
      ],
    },
  });
  assert.equal(result.mode, 'deep');
  assert.equal(result.claimContext?.total_recoverable_inr, 38400);
  assert.equal(result.claimContext?.findings.length, 1);
});
