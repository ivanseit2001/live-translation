/**
 * Captures tab audio, detects end-of-sentence pauses (silence),
 * and flushes audio chunks for transcription + translation.
 *
 * IMPORTANT: use setInterval (not requestAnimationFrame). Offscreen
 * documents are often not painted, so rAF may never fire and chunks
 * would never flush.
 */

let mediaStream = null;
let audioContext = null;
let analyser = null;
let mediaRecorder = null;
let recordedChunks = [];
let recordingStartedAt = 0;
let silenceTimer = null;
let monitorTimer = null;
let speechActive = false;
let running = false;
let processing = false;
let pendingBlob = null;
let config = {
  silenceDelayMs: 900,
  minChunkMs: 1200,
  maxChunkMs: 8000,
  sttMode: "cloud", // cloud STT via service worker (ElevenLabs or OpenAI)
  sourceLanguage: "auto"
};

// Tab-capture RMS is often quieter than mic input.
const SPEECH_THRESHOLD = 0.008;
const SILENCE_THRESHOLD = 0.004;
const MONITOR_MS = 100;

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "OFFSCREEN_PING") {
    sendResponse({ ok: true });
    return false;
  }
  if (message.type === "OFFSCREEN_START") {
    // Respond immediately so the popup is not blocked by first-time model download.
    sendResponse({ ok: true });
    start(message.streamId, message.settings).catch((err) => {
      status("error", err.message || String(err));
    });
    return false;
  }
  if (message.type === "OFFSCREEN_STOP") {
    stop();
    sendResponse({ ok: true });
    return false;
  }
  return false;
});

async function start(streamId, settings = {}) {
  stop();
  config = { ...config, ...settings };
  running = true;

  mediaStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: streamId
      }
    },
    video: false
  });

  // Play tab audio so the user still hears it (tabCapture mutes the tab otherwise).
  const audioEl = document.createElement("audio");
  audioEl.srcObject = mediaStream;
  audioEl.autoplay = true;
  window.__rtsAudioEl = audioEl;
  try {
    await audioEl.play();
  } catch {
    // autoplay can fail silently in offscreen; stream still captured
  }

  audioContext = new AudioContext();
  if (audioContext.state === "suspended") {
    try {
      await audioContext.resume();
    } catch {
      // continue; MediaRecorder does not need AudioContext
    }
  }

  const source = audioContext.createMediaStreamSource(mediaStream);
  analyser = audioContext.createAnalyser();
  analyser.fftSize = 2048;
  source.connect(analyser);

  beginRecorder();
  monitorLevels();
  status("listening");
  heartbeat("Capture started — waiting for speech");
}

function beginRecorder() {
  if (!running || !mediaStream) return;

  recordedChunks = [];
  speechActive = false;
  clearTimeout(silenceTimer);
  silenceTimer = null;

  const mimeType = pickMimeType();
  mediaRecorder = new MediaRecorder(mediaStream, mimeType ? { mimeType } : undefined);
  recordingStartedAt = Date.now();

  mediaRecorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) recordedChunks.push(e.data);
  };

  mediaRecorder.onstop = () => {
    if (!running) return;
    const duration = Date.now() - recordingStartedAt;
    const chunks = recordedChunks;
    const type = mediaRecorder?.mimeType || "audio/webm";
    recordedChunks = [];

    // Resume recording immediately so model/API latency does not drop audio.
    beginRecorder();
    speechActive = false;

    if (duration >= config.minChunkMs && chunks.length > 0) {
      const blob = new Blob(chunks, { type });
      enqueueChunk(blob, duration);
    }
  };

  try {
    mediaRecorder.start(250);
  } catch (err) {
    status("error", err.message || String(err));
  }
}

function monitorLevels() {
  clearInterval(monitorTimer);
  const data = new Float32Array(analyser.fftSize);

  monitorTimer = setInterval(() => {
    if (!running || !analyser || !mediaRecorder) return;

    try {
      analyser.getFloatTimeDomainData(data);
    } catch {
      return;
    }

    const rms = computeRms(data);
    const elapsed = Date.now() - recordingStartedAt;

    if (rms >= SPEECH_THRESHOLD) {
      speechActive = true;
      clearTimeout(silenceTimer);
      silenceTimer = null;
    } else if (speechActive && rms <= SILENCE_THRESHOLD) {
      if (!silenceTimer) {
        silenceTimer = setTimeout(() => {
          flushRecorder("silence");
        }, config.silenceDelayMs);
      }
    }

    // Hard flush so continuous BGM / streams still produce chunks.
    if (elapsed >= config.maxChunkMs) {
      flushRecorder("max_chunk");
    }
  }, MONITOR_MS);
}

function flushRecorder(reason) {
  if (!mediaRecorder || mediaRecorder.state !== "recording") return;
  clearTimeout(silenceTimer);
  silenceTimer = null;
  heartbeat(`Flushing audio (${reason})`);
  try {
    mediaRecorder.stop();
  } catch {
    // ignore
  }
}

function enqueueChunk(blob, durationMs = 0) {
  const item = { blob, durationMs };
  if (processing) {
    // Keep only the latest backlog item to avoid unbounded lag.
    pendingBlob = item;
    return;
  }
  processChunk(item);
}

async function processChunk(item) {
  processing = true;
  try {
    await sendAudioChunk(item.blob, item.durationMs);
  } finally {
    processing = false;
    if (pendingBlob && running) {
      const next = pendingBlob;
      pendingBlob = null;
      processChunk(next);
    }
  }
}

async function sendAudioChunk(blob, durationMs = 0) {
  status("processing");
  heartbeat(`Sending audio chunk (${Math.round(blob.size / 1024)} KB)`);
  const base64 = await blobToBase64(blob);
  try {
    const res = await chrome.runtime.sendMessage({
      type: "AUDIO_CHUNK",
      base64,
      mimeType: blob.type || "audio/webm",
      durationMs
    });
    if (res?.ok === false) {
      status("error", res.error || "Audio chunk failed");
      return;
    }
  } catch (err) {
    status("error", err.message);
    return;
  }
  if (running) status("listening");
}

function stop() {
  running = false;
  processing = false;
  pendingBlob = null;
  clearTimeout(silenceTimer);
  silenceTimer = null;
  clearInterval(monitorTimer);
  monitorTimer = null;

  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    try {
      mediaRecorder.onstop = null;
      mediaRecorder.stop();
    } catch {
      // ignore
    }
  }
  mediaRecorder = null;
  recordedChunks = [];

  if (audioContext) {
    try {
      audioContext.close();
    } catch {
      // ignore
    }
  }
  audioContext = null;
  analyser = null;

  if (mediaStream) {
    mediaStream.getTracks().forEach((t) => t.stop());
  }
  mediaStream = null;

  if (window.__rtsAudioEl) {
    window.__rtsAudioEl.srcObject = null;
    window.__rtsAudioEl = null;
  }
}

function computeRms(data) {
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
  return Math.sqrt(sum / data.length);
}

function pickMimeType() {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c)) return c;
  }
  return "";
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result;
      if (typeof result !== "string") {
        reject(new Error("Failed to encode audio"));
        return;
      }
      resolve(result.split(",")[1] || "");
    };
    reader.onerror = () => reject(reader.error || new Error("FileReader failed"));
    reader.readAsDataURL(blob);
  });
}

function status(statusName, error, progress) {
  chrome.runtime
    .sendMessage({
      type: "OFFSCREEN_STATUS",
      status: statusName,
      error: error || null,
      progress: progress ?? null
    })
    .catch(() => {});
}

function heartbeat(detail) {
  chrome.runtime
    .sendMessage({
      type: "OFFSCREEN_HEARTBEAT",
      detail: detail || "",
      at: Date.now()
    })
    .catch(() => {});
}
