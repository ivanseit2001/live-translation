/**
 * Captures tab audio, detects end-of-sentence pauses (silence),
 * and flushes audio chunks for transcription + translation.
 *
 * Uses setInterval (not requestAnimationFrame) because offscreen documents
 * are often not painted, so rAF may never fire.
 */

const DEFAULT_CONFIG = {
  silenceDelayMs: 550,
  minChunkMs: 600,
  maxChunkMs: 4500
};

// Base thresholds for quiet tabs; adaptive noise floor raises these on BGM/noisy streams.
const SPEECH_THRESHOLD = 0.008;
const SILENCE_THRESHOLD = 0.004;
const NOISE_FLOOR_MIN = 0.003;
const NOISE_FLOOR_MAX = 0.025;
const NOISE_WINDOW_SAMPLES = 40; // ~4s at 100ms monitor interval
const MONITOR_MS = 100;

let stream = null;
let playback = null;
let audioContext = null;
let analyser = null;
let mediaRecorder = null;
let recordedChunks = [];
let rmsHistory = [];
let recordingStartedAt = 0;
let silenceTimer = null;
let monitorTimer = null;
let speechActive = false;
let running = false;
let processing = false;
let pendingBlob = null;
let config = { ...DEFAULT_CONFIG };

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "OFFSCREEN_PING") {
    sendResponse({ ok: true });
    return false;
  }

  if (message?.type === "OFFSCREEN_START") {
    startCapture(message.streamId, message.settings)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => {
        const text = error?.message || String(error);
        sendStatus("error", text);
        sendResponse({ ok: false, error: text });
      });
    return true;
  }

  if (message?.type === "OFFSCREEN_STOP") {
    stopCapture();
    sendResponse({ ok: true });
    return false;
  }

  return false;
});

async function startCapture(streamId, settings = {}) {
  stopCapture();
  config = { ...DEFAULT_CONFIG, ...settings };
  running = true;

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        mandatory: {
          chromeMediaSource: "tab",
          chromeMediaSourceId: streamId
        }
      },
      video: false
    });

    // Play tab audio so the user still hears it (tabCapture mutes the tab otherwise).
    playback = document.createElement("audio");
    playback.autoplay = true;
    playback.srcObject = stream;
    try {
      await playback.play();
    } catch {
      // Autoplay can fail silently in offscreen; stream is still captured.
    }

    const activeStream = stream;
    activeStream.getTracks().forEach((track) => {
      track.addEventListener("ended", () => {
        if (stream !== activeStream) return;
        stopCapture();
        sendStatus("idle");
      }, { once: true });
    });

    audioContext = new AudioContext();
    if (audioContext.state === "suspended") {
      try {
        await audioContext.resume();
      } catch {
        // Continue; MediaRecorder does not require AudioContext.
      }
    }

    const source = audioContext.createMediaStreamSource(stream);
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 2048;
    source.connect(analyser);

    beginRecorder();
    monitorLevels();
    sendStatus("listening");
    sendHeartbeat("Capture started — waiting for speech");
  } catch (error) {
    stopCapture();
    throw error;
  }
}

function beginRecorder() {
  if (!running || !stream) return;

  recordedChunks = [];
  speechActive = false;
  clearTimeout(silenceTimer);
  silenceTimer = null;

  const mimeType = pickMimeType();
  mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  recordingStartedAt = Date.now();

  mediaRecorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) {
      recordedChunks.push(event.data);
    }
  };

  mediaRecorder.onstop = () => {
    if (!running) return;

    const duration = Date.now() - recordingStartedAt;
    const chunks = recordedChunks;
    const type = mediaRecorder?.mimeType || "audio/webm";
    recordedChunks = [];

    // Resume recording immediately so API latency does not drop audio.
    beginRecorder();

    if (duration >= config.minChunkMs && chunks.length > 0) {
      const blob = new Blob(chunks, { type });
      enqueueChunk(blob, duration);
    }
  };

  try {
    mediaRecorder.start(100);
  } catch (error) {
    sendStatus("error", error?.message || String(error));
  }
}

function estimateNoiseFloor(rms) {
  //Added estimateNoiseFloor(rms) using the 20th percentile of a 4-second rolling RMS window (NOISE_WINDOW_SAMPLES = 40, clamped between 0.003 and 0.025),
  //raising silenceThreshold and speechThreshold dynamically on streams with background music or ambient noise so pauses still flush before maxChunkMs.
  rmsHistory.push(rms);
  if (rmsHistory.length > NOISE_WINDOW_SAMPLES) {
    rmsHistory.shift();
  }
  if (rmsHistory.length < 5) {
    return NOISE_FLOOR_MIN;
  }
  const sorted = [...rmsHistory].sort((a, b) => a - b);
  const p20 = sorted[Math.floor(sorted.length * 0.2)];
  return Math.min(NOISE_FLOOR_MAX, Math.max(NOISE_FLOOR_MIN, p20));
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
    const noiseFloor = estimateNoiseFloor(rms);
    const silenceThreshold = Math.max(SILENCE_THRESHOLD, noiseFloor * 1.45);
    const speechThreshold = Math.max(SPEECH_THRESHOLD, noiseFloor * 2.0);
    const elapsed = Date.now() - recordingStartedAt;

    if (rms >= speechThreshold) {
      speechActive = true;
      clearTimeout(silenceTimer);
      silenceTimer = null;
    } else if (speechActive && rms <= silenceThreshold) {
      if (!silenceTimer) {
        silenceTimer = setTimeout(() => {
          flushRecorder("silence");
        }, config.silenceDelayMs);
      }
    }

    // Hard flush so continuous speech or background audio still produces chunks.
    if (elapsed >= config.maxChunkMs) {
      flushRecorder("max_chunk");
    }
  }, MONITOR_MS);
}

function flushRecorder(reason) {
  if (!mediaRecorder || mediaRecorder.state !== "recording") return;
  clearTimeout(silenceTimer);
  silenceTimer = null;
  sendHeartbeat(`Flushing audio (${reason})`);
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
  sendStatus("processing");
  sendHeartbeat(`Sending audio chunk (${Math.round(blob.size / 1024)} KB)`);

  try {
    const base64 = await blobToBase64(blob);
    if (!running) return;

    const res = await chrome.runtime.sendMessage({
      type: "AUDIO_CHUNK",
      base64,
      mimeType: blob.type || "audio/webm",
      durationMs
    });
    if (res?.ok === false) {
      if (running) sendStatus("error", res.error || "Audio chunk failed");
      return;
    }
  } catch (error) {
    if (running) sendStatus("error", error?.message || String(error));
    return;
  }

  if (running) sendStatus("listening");
}

function stopCapture() {
  running = false;
  processing = false;
  pendingBlob = null;
  speechActive = false;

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
  rmsHistory = [];

  if (audioContext) {
    try {
      audioContext.close();
    } catch {
      // ignore
    }
  }
  audioContext = null;
  analyser = null;

  playback?.pause();
  if (playback) playback.srcObject = null;
  playback = null;

  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
}

function computeRms(data) {
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
  return Math.sqrt(sum / data.length);
}

function pickMimeType() {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  for (const candidate of candidates) {
    if (MediaRecorder.isTypeSupported(candidate)) return candidate;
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

function sendStatus(statusName, error) {
  chrome.runtime
    .sendMessage({
      type: "OFFSCREEN_STATUS",
      status: statusName,
      error: error || null
    })
    .catch(() => {});
}

function sendHeartbeat(detail) {
  chrome.runtime
    .sendMessage({
      type: "OFFSCREEN_HEARTBEAT",
      detail: detail || "",
      at: Date.now()
    })
    .catch(() => {});
}
