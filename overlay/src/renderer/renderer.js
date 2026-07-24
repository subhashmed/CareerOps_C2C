// Renderer process: mic level meter (build-order step 3 proof-of-concept),
// STT transcript display (step 4), and coaching answer display (step 5).

const micMeterFill = document.getElementById('mic-meter-fill');
const sttToggleBtn = document.getElementById('stt-toggle');
const askCoachBtn = document.getElementById('ask-coach');
const resetBtn = document.getElementById('reset');
const transcriptBox = document.getElementById('transcript');
const coachBox = document.getElementById('coach-answer');
const statusDot = document.getElementById('status-dot');

let sttRunning = false;
let liveTranscript = '';

// --- Sprint 3: resume / job-description personalization --------------------
const resumeInput = document.getElementById('resume-input');
const jdInput = document.getElementById('jd-input');
const saveSetupBtn = document.getElementById('save-setup');
const setupSavedHint = document.getElementById('setup-saved-hint');

function currentContext() {
  const resume = resumeInput.value.trim();
  const jd = jdInput.value.trim();
  const parts = [];
  if (resume) parts.push(`Resume:\n${resume}`);
  if (jd) parts.push(`Target job description:\n${jd}`);
  return parts.join('\n\n');
}

async function loadSetup() {
  const config = await window.overlay.getConfig();
  if (config?.resume) resumeInput.value = config.resume;
  if (config?.jobDescription) jdInput.value = config.jobDescription;
}
loadSetup();

saveSetupBtn.addEventListener('click', async () => {
  await window.overlay.setConfig({
    resume: resumeInput.value,
    jobDescription: jdInput.value,
  });
  setupSavedHint.textContent = 'Saved ✓';
  setTimeout(() => (setupSavedHint.textContent = ''), 1500);
});

// --- Sprint 4: advanced settings (opacity, whisper paths, backend URL) -----
const opacitySlider = document.getElementById('opacity-slider');
const whisperBinInput = document.getElementById('whisper-bin-input');
const whisperModelInput = document.getElementById('whisper-model-input');
const backendUrlInput = document.getElementById('backend-url-input');
const saveAdvancedBtn = document.getElementById('save-advanced');
const advancedSavedHint = document.getElementById('advanced-saved-hint');

async function loadAdvancedSettings() {
  const config = await window.overlay.getConfig();
  if (typeof config?.opacity === 'number') opacitySlider.value = config.opacity;
  if (config?.whisperBin) whisperBinInput.value = config.whisperBin;
  if (config?.whisperModel) whisperModelInput.value = config.whisperModel;
  if (config?.backendUrl) backendUrlInput.value = config.backendUrl;
}
loadAdvancedSettings();

opacitySlider.addEventListener('input', () => {
  window.overlay.setOpacity(Number(opacitySlider.value));
});

saveAdvancedBtn.addEventListener('click', async () => {
  await window.overlay.setConfig({
    whisperBin: whisperBinInput.value.trim(),
    whisperModel: whisperModelInput.value.trim(),
    backendUrl: backendUrlInput.value.trim(),
  });
  advancedSavedHint.textContent = 'Saved ✓ (backend URL change needs a restart)';
  setTimeout(() => (advancedSavedHint.textContent = ''), 3000);
});

// --- Step 3: prove mic capture works with a live level meter ---------------
async function startMicMeter() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const audioCtx = new AudioContext();
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);

    const data = new Uint8Array(analyser.frequencyBinCount);

    function tick() {
      analyser.getByteFrequencyData(data);
      const avg = data.reduce((a, b) => a + b, 0) / data.length;
      const pct = Math.min(100, Math.round((avg / 128) * 100));
      micMeterFill.style.width = pct + '%';
      requestAnimationFrame(tick);
    }
    tick();
  } catch (err) {
    console.error('Mic capture failed:', err);
    transcriptBox.textContent = `Mic permission/capture error: ${err.message}`;
  }
}
startMicMeter();

// --- Step 4: whisper.cpp transcript stream ----------------------------------
// main.js strips ANSI codes/metadata and sends { full, delta } — full is the
// deduped running transcript, delta is just what's new since the last event.
window.overlay.onTranscript((payload) => {
  liveTranscript = typeof payload === 'string' ? payload : payload.full;
  transcriptBox.textContent = liveTranscript;
  transcriptBox.scrollTop = transcriptBox.scrollHeight;
});

window.overlay.onSTTError((msg) => {
  transcriptBox.textContent = `[STT error] ${msg}`;
});

window.overlay.onSTTStopped(() => {
  sttRunning = false;
  sttToggleBtn.textContent = 'Start listening';
  sttToggleBtn.classList.remove('active');
  statusDot.classList.remove('live');
});

sttToggleBtn.addEventListener('click', async () => {
  if (!sttRunning) {
    const result = await window.overlay.startSTT();
    if (result?.ok) {
      sttRunning = true;
      sttToggleBtn.textContent = 'Stop listening';
      sttToggleBtn.classList.add('active');
      statusDot.classList.add('live');
    }
  } else {
    await window.overlay.stopSTT();
    sttRunning = false;
    sttToggleBtn.textContent = 'Start listening';
    sttToggleBtn.classList.remove('active');
    statusDot.classList.remove('live');
  }
});

// --- Step 5: send transcript to the coaching agent, stream answer back -----
// Also tracks time-to-first-token and total answer time against ROADMAP.md's
// <2s latency budget (Sprint 2 / Sprint 6 hardening).
const latencyBadge = document.getElementById('latency-badge');
const LATENCY_BUDGET_MS = 2000;

let coachAnswer = '';
let askStartedAt = null;
let firstTokenAt = null;

function formatLatencyBadge() {
  if (askStartedAt === null) return '';
  const ttft = firstTokenAt !== null ? Math.round(firstTokenAt - askStartedAt) : null;
  const total = Math.round(performance.now() - askStartedAt);
  return ttft !== null ? `first token ${ttft}ms · elapsed ${total}ms` : `waiting… ${total}ms`;
}

let latencyTicker = null;

window.overlay.onCoachToken((token) => {
  if (firstTokenAt === null) {
    firstTokenAt = performance.now();
  }
  coachAnswer += token;
  coachBox.textContent = coachAnswer;
  coachBox.scrollTop = coachBox.scrollHeight;
  latencyBadge.textContent = formatLatencyBadge();
});

window.overlay.onCoachDone(() => {
  askCoachBtn.disabled = false;
  askCoachBtn.textContent = 'Get coaching';
  if (latencyTicker) {
    clearInterval(latencyTicker);
    latencyTicker = null;
  }
  const total = askStartedAt !== null ? Math.round(performance.now() - askStartedAt) : null;
  latencyBadge.textContent = formatLatencyBadge();
  latencyBadge.classList.toggle('over-budget', total !== null && total > LATENCY_BUDGET_MS);
  latencyBadge.classList.toggle('under-budget', total !== null && total <= LATENCY_BUDGET_MS);
  if (total !== null) {
    console.log(`[latency] first_token_ms=${firstTokenAt ? Math.round(firstTokenAt - askStartedAt) : 'n/a'} total_ms=${total}`);
  }
});

window.overlay.onCoachError((msg) => {
  coachBox.textContent += `\n[Coach error] ${msg}`;
  askCoachBtn.disabled = false;
  askCoachBtn.textContent = 'Get coaching';
  if (latencyTicker) {
    clearInterval(latencyTicker);
    latencyTicker = null;
  }
});

askCoachBtn.addEventListener('click', async () => {
  if (!liveTranscript.trim()) {
    coachBox.textContent = 'Nothing transcribed yet — start listening first.';
    return;
  }
  coachAnswer = '';
  coachBox.textContent = '';
  askCoachBtn.disabled = true;
  askCoachBtn.textContent = 'Thinking…';
  askStartedAt = performance.now();
  firstTokenAt = null;
  latencyBadge.classList.remove('over-budget', 'under-budget');
  latencyTicker = setInterval(() => {
    latencyBadge.textContent = formatLatencyBadge();
  }, 200);
  window.overlay.askCoach(liveTranscript, currentContext());
});

resetBtn.addEventListener('click', async () => {
  liveTranscript = '';
  coachAnswer = '';
  transcriptBox.textContent = '';
  coachBox.textContent = '';
  await window.overlay.resetCoach();
});

// --- Click-through indicator -------------------------------------------------
window.overlay.onClickThroughChanged((enabled) => {
  document.getElementById('panel').style.opacity = enabled ? '0.5' : '1';
});
