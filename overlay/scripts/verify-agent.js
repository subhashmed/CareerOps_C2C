#!/usr/bin/env node
/**
 * Manual verification script for the deep-agent backend (Sprint 6 hardening).
 *
 * Run this instead of opening the full overlay to sanity-check the backend
 * connection, measure latency against ROADMAP.md's <2s budget, and verify
 * the NVIDIA NIM -> OpenRouter fallback actually fires.
 *
 * Usage (from overlay/):
 *   node scripts/verify-agent.js
 *   node scripts/verify-agent.js "Tell me about a time you handled conflict."
 *
 * To test the fallback path: temporarily rename/blank NVIDIA_API_KEY in the
 * *backend's* .env (repo root), restart `uv run langgraph dev`, and re-run
 * this script — it should still get an answer via OpenRouter. Watch the
 * backend server logs to confirm which provider actually served the request.
 */

require('dotenv').config();
const { askCoach, resetThread } = require('../src/agent/client');

const DEFAULT_QUESTION =
  'Tell me about a time you had to deliver difficult feedback to a teammate.';

async function main() {
  const question = process.argv.slice(2).join(' ') || DEFAULT_QUESTION;

  console.log(`Backend: ${process.env.DEEP_AGENT_SERVER_URL || 'http://127.0.0.1:2024'}`);
  console.log(`Prompt:  ${question}\n`);

  resetThread();

  const start = Date.now();
  let firstTokenMs = null;
  let answer = '';

  try {
    await askCoach(question, (token) => {
      if (firstTokenMs === null) {
        firstTokenMs = Date.now() - start;
        process.stdout.write('\n[streaming] ');
      }
      answer += token;
      process.stdout.write(token);
    });
  } catch (err) {
    console.error('\n\nFAILED:', err.message);
    console.error(
      'Is `uv run langgraph dev` running, and does overlay/.env DEEP_AGENT_SERVER_URL match it?'
    );
    process.exitCode = 1;
    return;
  }

  const totalMs = Date.now() - start;
  const budget = 2000;

  console.log('\n\n--- Latency ---');
  console.log(`time to first token: ${firstTokenMs ?? 'n/a'}ms`);
  console.log(`total time:          ${totalMs}ms`);
  console.log(`budget:              ${budget}ms  ->  ${totalMs <= budget ? 'PASS' : 'OVER BUDGET'}`);

  if (!answer.trim()) {
    console.warn('\nWarning: received an empty answer. Check the raw stream chunk shape in ' +
      'src/agent/client.js — the SDK response format may not match what\'s parsed there.');
  }
}

main();
