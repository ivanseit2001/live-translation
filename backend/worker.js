import { getSettings, getSessionState, setSessionState, getSttProvider, pipelineLabel } from "./storage.js";
import { transcribeAudio, translateText } from "./api.js";

const OFFSCREEN_URL = "offscreen/offscreen.html";
const OFFSCREEN_ONLY = new Set(["OFFSCREEN_START", "OFFSCREEN_STOP", "OFFSCREEN_PING"]);
/** Serialize STT and translation separately so chunk N+1 can transcribe while chunk N translates. */
let sttQueue = Promise.resolve();
let translateQueue = Promise.resolve();
let activeSttCount = 0;
let pendingTranslationCount = 0;

chrome.runtime.onInstalled.addListener(() => {
  console.log("Live Translation installed");
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message?.type || OFFSCREEN_ONLY.has(message.type)) {
    return false;
  }

  handleMessage(message)
    .then(sendResponse)
    .catch(async (err) => {
          console.error(err);
          const text = err?.message || String(err);
          if (
            message?.type === "AUDIO_CHUNK" ||
            message?.type === "TEXT_CHUNK" ||
            message?.type === "START_CAPTURE"
          ) {
            await setSessionState({ status: "error", lastError: text });
            broadcastToPopup({ type: "SESSION_UPDATED" });
          }
          sendResponse({ ok: false, error: text });
        });
  return true; // Keep the message channel open for async response
});
function createEntryId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function queuePendingAndTranslate(tabId, transcript, settings, awaitTranslation = false) {
  const entryId = createEntryId();
  const pendingEntry = {
    id: entryId,
    original: transcript,
    translation: settings.showOriginal ? "Translating…" : transcript,
    showOriginal: settings.showOriginal,
    pending: true
  };

  await pushOverlay(tabId, pendingEntry, settings);

  pendingTranslationCount += 1;
  const job = translateQueue.then(() =>
    finishWithTranslation(tabId, entryId, transcript, settings)
  );
  translateQueue = job.catch(async (err) => {
    console.error(err);
    const text = err?.message || String(err);
    const current = await getSessionState();
    if (current.active) {
      await setSessionState({ status: "error", lastError: text });
      broadcastToPopup({ type: "SESSION_UPDATED" });
    }
  });
  return awaitTranslation ? translateQueue : { ok: true, transcript, queuedTranslation: true };
}

async function finishWithTranslation(tabId, entryId, transcript, settings) {
  try {
    const before = await getSessionState();
    if (!before.active || before.tabId !== tabId) {
      return { ok: false, skipped: true };
    }

    await setSessionState({
      status: activeSttCount > 0 ? "transcribing" : "translating",
      lastDetail: `Translating: ${transcript.slice(0, 80)}`
    });
    broadcastToPopup({ type: "SESSION_UPDATED" });

    const translation = await translateText(transcript, settings);

    const after = await getSessionState();
    if (!after.active || after.tabId !== tabId) {
      return { ok: false, skipped: true };
    }

    const finalEntry = {
      id: entryId,
      original: transcript,
      translation: translation || transcript,
      showOriginal: settings.showOriginal,
      pending: false
    };

    await updateOverlay(tabId, finalEntry, settings);

    const remaining = Math.max(0, pendingTranslationCount - 1);
    await setSessionState({
      status: activeSttCount > 0 ? "transcribing" : remaining > 0 ? "translating" : "listening",
      lastError: null,
      lastDetail: `Shown: ${(translation || transcript).slice(0, 80)}`
    });
    broadcastToPopup({ type: "SESSION_UPDATED" });
    return { ok: true, transcript, translation };
  } finally {
    pendingTranslationCount = Math.max(0, pendingTranslationCount - 1);
  }
}

async function sendOverlayMessage(tabId, payload, settings) {
  try {
    await chrome.tabs.sendMessage(tabId, payload);
    return;
  } catch {
    // Content script may have been wiped by YouTube navigation — reinject.
  }

  await ensureOverlay(tabId, settings);
  await chrome.tabs.sendMessage(tabId, payload);
}

async function pushOverlay(tabId, entry, settings) {
  await sendOverlayMessage(
    tabId,
    {
      type: "OVERLAY_PUSH",
      entry,
      settings: pickDisplaySettings(settings)
    },
    settings
  );
}

async function updateOverlay(tabId, entry, settings) {
  await sendOverlayMessage(
    tabId,
    {
      type: "OVERLAY_UPDATE",
      entry,
      settings: pickDisplaySettings(settings)
    },
    settings
  );
}
async function ensureOverlay(tabId, settings) {
  const payload = {
    type: "OVERLAY_RESET",
    idleMessage: "Listening for speech…",
    settings: pickDisplaySettings(settings)
  };

  try {
    await chrome.tabs.sendMessage(tabId, { type: "OVERLAY_PING" });
    await chrome.tabs.sendMessage(tabId, payload);
    return;
  } catch {
    // inject and retry
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content/overlay.js"]
    });
  } catch (err) {
    throw new Error(
      err?.message ||
        "Could not inject the subtitle overlay. Allow site access when prompted, then try again."
    );
  }
  try {
    await chrome.scripting.insertCSS({
      target: { tabId },
      files: ["content/overlay.css"]
    });
  } catch {
    // Inline styles in overlay.js still apply
  }
  await chrome.tabs.sendMessage(tabId, payload);
}

function pickDisplaySettings(settings) {
  return {
    fontSize: settings.fontSize,
    fontColor: settings.fontColor,
    fontFamily: settings.fontFamily,
    backgroundColor: settings.backgroundColor,
    backgroundOpacity: settings.backgroundOpacity,
    textAlign: settings.textAlign,
    position: settings.position,
    overlayWidth: settings.overlayWidth,
    overlayUseCustomPos: Boolean(settings.overlayUseCustomPos),
    overlayLeftPct: settings.overlayLeftPct,
    overlayTopPct: settings.overlayTopPct,
    maxLines: settings.maxLines,
    lineSpacing: settings.lineSpacing,
    padding: settings.padding,
    borderRadius: settings.borderRadius,
    overlayOffset: settings.overlayOffset,
    showOriginal: settings.showOriginal
  };
}

async function startCapture(requestedTabId) {
  const settings = await getSettings();

  if (settings.provider === "elevenlabs_openrouter") {
    if (!settings.elevenlabsApiKey) {
      throw new Error("ElevenLabs API key is missing. Add it in Options, or switch to OpenRouter only.");
    }
    if (!settings.openrouterApiKey) {
      throw new Error("OpenRouter API key is missing. Add it in Options.");
    }
  } else if (settings.provider === "openrouter_only") {
    if (!settings.openrouterApiKey) {
      throw new Error("OpenRouter API key is missing. Add it in Options.");
    }
  } else {
    throw new Error(
      "Unknown pipeline. Choose ElevenLabs + OpenRouter or OpenRouter only in Options."
    );
  }

  const tabId = requestedTabId ?? (await getActiveTabId());
  if (tabId == null) throw new Error("No active tab found.");

  const tab = await chrome.tabs.get(tabId);
  if (
    !tab.url ||
    tab.url.startsWith("chrome://") ||
    tab.url.startsWith("chrome-extension://") ||
    tab.url.startsWith("edge://") ||
    tab.url.startsWith("about:")
  ) {
    throw new Error("Cannot capture this page. Open a normal site like YouTube or Twitch.");
  }

  // Overlay injection needs optional host access for this origin (granted from the popup).
  await assertSiteAccess(tab.url);

  const session = await getSessionState();
  if (session.active) {
    await stopCapture();
  }

  await ensureOffscreenDocument();
  await waitForOffscreenReady();

  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });

  const startResult = await chrome.runtime.sendMessage({
    type: "OFFSCREEN_START",
    streamId,
    settings: {
      silenceDelayMs: settings.silenceDelayMs,
      minChunkMs: settings.minChunkMs,
      maxChunkMs: settings.maxChunkMs,
      // Cloud STT runs in the service worker for all pipelines.
      sttMode: "cloud",
      sttProvider: getSttProvider(settings),
      sourceLanguage: settings.sourceLanguage
    }
  });
  if (startResult && startResult.ok === false) {
    throw new Error(startResult.error || "Offscreen capture failed to start");
  }

  await ensureOverlay(tabId, settings);

  await setSessionState({
    active: true,
    tabId,
    status: "listening",
    lastError: null,
    lastDetail: `Using ${pipelineLabel(settings)}`,
    audioMsProcessed: 0,
    chunksProcessed: 0
  });
  broadcastToPopup({ type: "SESSION_UPDATED" });

  return { ok: true, tabId };
}

async function stopCapture() {
  activeSttCount = 0;
  pendingTranslationCount = 0;

  try {
    await chrome.runtime.sendMessage({ type: "OFFSCREEN_STOP" });
  } catch {
    // offscreen may already be gone
  }

  const session = await getSessionState();
  if (session.tabId != null) {
    try {
      await chrome.tabs.sendMessage(session.tabId, { type: "OVERLAY_CLEAR" });
    } catch {
      // tab closed or no content script
    }
  }

  await setSessionState({
    active: false,
    tabId: null,
    status: "idle",
    lastError: null,
    lastDetail: null
  });
  broadcastToPopup({ type: "SESSION_UPDATED" });
  return { ok: true };
}

async function getActiveTabId() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id ?? null;
}

async function waitForOffscreenReady(timeoutMs = 4000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await chrome.runtime.sendMessage({ type: "OFFSCREEN_PING" });
      if (res?.ok) return;
    } catch {
      // not ready yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Audio capture page failed to initialize.");
}

async function ensureOffscreenDocument() {
  const existing = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_URL)]
  });
  if (existing.length > 0) return;

  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: ["USER_MEDIA", "AUDIO_PLAYBACK"],
    justification: "Capture and process tab audio for realtime subtitle translation."
  });
}

async function assertSiteAccess(urlString) {
  let originPattern;
  try {
    const url = new URL(urlString);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw new Error("unsupported");
    }
    originPattern = `${url.origin}/*`;
  } catch {
    throw new Error("Cannot capture this page. Open a normal site like YouTube or Twitch.");
  }

  const allowed = await chrome.permissions.contains({ origins: [originPattern] });
  if (!allowed) {
    throw new Error(
      "Site access is required to show subtitles on this page. Click Start again and allow access."
    );
  }
}
async function handleTextChunk(message) {
  const session = await getSessionState();
  if (!session.active || session.tabId == null) {
    return { ok: false, error: "Not capturing" };
  }

  const settings = await getSettings();
  const transcript = (message.transcript || "").trim();
  if (!transcript) {
    await setSessionState({ status: "listening" });
    return { ok: true, skipped: true };
  }

  return queuePendingAndTranslate(session.tabId, transcript, settings, true);
}

async function handleAudioChunk(message) {
  const session = await getSessionState();
  if (!session.active || session.tabId == null) {
    return { ok: false, error: "Not capturing" };
  }

  const settings = await getSettings();
  activeSttCount += 1;
  await setSessionState({ status: "transcribing", lastError: null });
  broadcastToPopup({ type: "SESSION_UPDATED" });

  try {
    const bytes = base64ToUint8Array(message.base64);
    const blob = new Blob([bytes], { type: message.mimeType || "audio/webm" });
    const durationMs = Number(message.durationMs) || 0;

    if (blob.size < 2000) {
      if (pendingTranslationCount === 0) {
        await setSessionState({ status: "listening" });
      }
      return { ok: true, skipped: true };
    }

    const transcript = await transcribeAudio(blob, settings);

    // Count audio toward usage even if transcript is empty (STT still billed).
    if (durationMs > 0) {
      const latest = await getSessionState();
      await setSessionState({
        audioMsProcessed: (latest.audioMsProcessed || 0) + durationMs,
        chunksProcessed: (latest.chunksProcessed || 0) + 1
      });
    }

    const latestAfterStt = await getSessionState();
    if (!latestAfterStt.active || latestAfterStt.tabId !== session.tabId) {
      return { ok: true, skipped: true };
    }

    if (!transcript) {
      await setSessionState({
        status: pendingTranslationCount > 0 ? "translating" : "listening",
        lastDetail: "No speech detected in last chunk"
      });
      broadcastToPopup({ type: "SESSION_UPDATED" });
      return { ok: true, skipped: true };
    }

    // Show the transcript immediately and let translation run asynchronously
    // so the next audio chunk can start STT without waiting for OpenRouter.
    return await queuePendingAndTranslate(session.tabId, transcript, settings, false);
  } finally {
    activeSttCount = Math.max(0, activeSttCount - 1);
  }
}

function base64ToUint8Array(base64) {
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}
function broadcastToPopup(msg) {
  chrome.runtime.sendMessage(msg).catch(() => {});
}

async function handleMessage(message){
  switch (message.type) {
    case "GET_STATE":{
      const [settings,session]=await Promise.all([getSettings(),getSessionState()]);
      return { ok:true,settings,session };
    }
    case "START_CAPTURE":
      return startCapture(message.tabId);
    
    case "STOP_CAPTURE":
      return stopCapture();

    case "AUDIO_CHUNK": {
      const job = sttQueue.then(() => handleAudioChunk(message));
      sttQueue = job.catch(() => {});
      return job;
    }

    case "TEXT_CHUNK":
      return handleTextChunk(message);

    case "OFFSCREEN_STATUS": {
      const effectiveStatus =
        message.status === "listening" && (activeSttCount > 0 || pendingTranslationCount > 0)
          ? activeSttCount > 0
            ? "transcribing"
            : "translating"
          : message.status;

      await setSessionState({
        ...(effectiveStatus === "idle" || effectiveStatus === "error"
          ? { active: false, tabId: null }
          : {}),
        status: effectiveStatus,
        lastError: message.error || null
      });
      if (effectiveStatus === "listening" || effectiveStatus === "transcribing" || effectiveStatus === "processing") {
        await notifyOverlayStatus(effectiveStatus);
      }
      broadcastToPopup({ type: "SESSION_UPDATED" });
      return { ok: true };
    }


    case "OFFSCREEN_HEARTBEAT":
      await setSessionState({
        lastDetail: message.detail || null
      });
      broadcastToPopup({ type: "SESSION_UPDATED" });
      return { ok: true };

    case "OFFSCREEN_READY":
      return { ok: true };

    case "PING":
      return { ok: true };

    default:
      return { ok: false, error: `Unknown message: ${message.type}` };
  }
}
async function notifyOverlayStatus(statusName) {
  const session = await getSessionState();
  if (!session.active || session.tabId == null) return;

  let text = "Listening for speech…";
  if (statusName === "transcribing" || statusName === "processing") {
    text = "Transcribing…";
  } else if (statusName === "translating") {
    text = "Translating…";
  } else if (statusName === "loading_model") {
    text = "Loading speech model…";
  }

  try {
    await chrome.tabs.sendMessage(session.tabId, {
      type: "OVERLAY_STATUS",
      text
    });
  } catch {
    // ignore — overlay may not be ready yet
  }
}

chrome.storage.onChanged.addListener(async (_changes, area) => {
  if (area !== "sync") return;
  const session = await getSessionState();
  if (!session.active || session.tabId == null) return;
  const settings = await getSettings();
  try {
    await chrome.tabs.sendMessage(session.tabId, {
      type: "OVERLAY_STYLE",
      settings: pickDisplaySettings(settings)
    });
  } catch {
    // ignore
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const session = await getSessionState();
  if (session.active && session.tabId === tabId) {
    await stopCapture();
  }
});