import { getSettings, getSessionState, setSessionState, getSttProvider } from "../lib/storage.js";
import { transcribeAudio, translateText } from "../lib/api.js";

/** Serialize chunk processing so overlay lines stay in spoken order. */
let chunkQueue = Promise.resolve();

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
async function finishWithTranslation(tabId, transcript, settings) {
  await setSessionState({
    status: "translating",
    lastDetail: `Translating: ${transcript.slice(0, 80)}`
  });
  broadcastToPopup({ type: "SESSION_UPDATED" });

  const translation = await translateText(transcript, settings);

  const entry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    original: transcript,
    translation: translation || transcript,
    showOriginal: settings.showOriginal
  };

  await pushOverlay(tabId, entry, settings);

  await setSessionState({
    status: "listening",
    lastError: null,
    lastDetail: `Shown: ${(translation || transcript).slice(0, 80)}`
  });
  broadcastToPopup({ type: "SESSION_UPDATED" });
  return { ok: true, transcript, translation };
}
async function startCapture(requestedTabId) {
  const settings = await getSettings();
  //only provide elevenlabs_openrouter ai or openrouter ai only
  //if (settings.provider === "elevenlabs_openrouter" || settings.provider === "openrouter") 
  if (!settings.openrouterApiKey) {
    throw new Error("OpenRouter API key is required for translation. Add it in Options.");
  }
  if (!settings.elevenlabsApiKey) {
    throw new Error("ElevenLabs API key is missing. Add it in Options, or switch to an OpenAI pipeline.");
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

  // Overlay injection needs host access for this origin (granted from the popup).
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

  return finishWithTranslation(session.tabId, transcript, settings);
}
async function handleAudioChunk(message) {
  const session = await getSessionState();
  if (!session.active || session.tabId == null) {
    return { ok: false, error: "Not capturing" };
  }

  const settings = await getSettings();
  await setSessionState({ status: "transcribing", lastError: null });
  broadcastToPopup({ type: "SESSION_UPDATED" });

  const bytes = base64ToUint8Array(message.base64);
  const blob = new Blob([bytes], { type: message.mimeType || "audio/webm" });
  const durationMs = Number(message.durationMs) || 0;

  if (blob.size < 2000) {
    await setSessionState({ status: "listening" });
    return { ok: true, skipped: true };
  }

  const transcript = await transcribeAudio(blob, settings);

  // Count audio toward usage even if transcript is empty (STT still billed).
  if (durationMs > 0) {
    await setSessionState({
      audioMsProcessed: (session.audioMsProcessed || 0) + durationMs,
      chunksProcessed: (session.chunksProcessed || 0) + 1
    });
  }

  if (!transcript) {
    await setSessionState({ status: "listening", lastDetail: "No speech detected in last chunk" });
    broadcastToPopup({ type: "SESSION_UPDATED" });
    maybeRefreshUsage();
    return { ok: true, skipped: true };
  }

  const result = await finishWithTranslation(session.tabId, transcript, settings);
  maybeRefreshUsage();
  return result;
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
      const job = chunkQueue.then(() => handleAudioChunk(message));
      chunkQueue = job.catch(() => {});
      return job;
    }

    case "TEXT_CHUNK": {
      const job = chunkQueue.then(() => handleTextChunk(message));
      chunkQueue = job.catch(() => {});
      return job;
    }

    case "OFFSCREEN_STATUS":
      await setSessionState({
        status: message.status,
        lastError: message.error || null
      });
      if (message.status === "listening" || message.status === "transcribing" || message.status === "processing") {
        await notifyOverlayStatus(message.status);
      }
      broadcastToPopup({ type: "SESSION_UPDATED" });
      return { ok: true };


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