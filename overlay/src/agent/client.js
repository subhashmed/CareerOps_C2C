/**
 * Client for the local LangGraph `deep_agent` server (Epic D / Sprint 2).
 *
 * NOTE: the exact shape of streamed chunks from `@langchain/langgraph-sdk`
 * can vary by SDK version. Once you have `uv run langgraph dev` running,
 * console.log(chunk) once and confirm the shape matches what's parsed
 * below — adjust the `messages`/`messages/partial` handling if needed.
 * This is called out in ROADMAP.md Sprint 2 as a verify-and-adjust step.
 */

const { Client } = require('@langchain/langgraph-sdk');
const { loadConfig } = require('../config/store');

let client = null;
let threadId = null;

// Settings UI value (config.json) takes priority over .env (Sprint 4). Note:
// the client is cached after first use, so changing the backend URL mid-
// session requires a reset (see resetThread) or app restart to take effect.
function getClient() {
  if (!client) {
    const config = loadConfig();
    const apiUrl =
      config.backendUrl || process.env.DEEP_AGENT_SERVER_URL || 'http://127.0.0.1:2024';
    client = new Client({ apiUrl });
  }
  return client;
}

async function ensureThread() {
  if (threadId) return threadId;
  const c = getClient();
  const thread = await c.threads.create();
  threadId = thread.thread_id;
  return threadId;
}

/**
 * Send a transcript segment to the coaching agent and stream tokens back.
 * @param {string} transcript
 * @param {(token: string) => void} onToken
 * @param {string} [context] Resume/job-description text, prepended once to
 *   the first message of a new thread so later turns stay tailored without
 *   resending it every time (the thread keeps server-side history).
 */
async function askCoach(transcript, onToken, context) {
  const c = getClient();
  const isNewThread = !threadId;
  const tid = await ensureThread();
  const config = loadConfig();
  const assistantId =
    config.assistantId || process.env.DEEP_AGENT_ASSISTANT_ID || 'agent';

  let content = transcript;
  if (isNewThread && context && context.trim()) {
    content =
      'Candidate context (resume / target role — use only to tailor answers, ' +
      'do not repeat it back verbatim):\n' +
      context.trim() +
      '\n\n---\nLive transcript segment:\n' +
      transcript;
  }

  const stream = c.runs.stream(tid, assistantId, {
    input: { messages: [{ role: 'user', content }] },
    streamMode: 'messages',
  });

  for await (const chunk of stream) {
    if (chunk.event !== 'messages' && chunk.event !== 'messages/partial') continue;
    const items = Array.isArray(chunk.data) ? chunk.data : [chunk.data];
    for (const item of items) {
      const content = item?.content;
      if (typeof content === 'string' && content) {
        onToken(content);
      } else if (Array.isArray(content)) {
        // Some providers return content as a list of blocks: [{type:"text", text:"..."}]
        for (const block of content) {
          if (block?.type === 'text' && block.text) onToken(block.text);
        }
      }
    }
  }
}

/** Reset the conversation thread (e.g. when the user starts a new practice session). */
function resetThread() {
  threadId = null;
}

module.exports = { askCoach, resetThread };
