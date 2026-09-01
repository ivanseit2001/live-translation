import { getSettings, getSessionState, setSessionState, getSttProvider } from "../lib/storage.js";
import { choose_provider, translateText } from "../api.js";

/** Serialize chunk processing so overlay lines stay in spoken order. */
let chunkQueue = Promise.resolve();

chrome.runtime.onInstalled.addListener(() => {
  console.log("Live Translation installed");
});

async function startCapture(requestedTabId) {
  const settings = await getSettings();

  if (settings.provider === "elevenlabs_claude") {
    if (!settings.anthropicApiKey) {
      throw new Error("Claude (Anthropic) API key is required for translation. Add it in Options.");
    }
    if (!settings.elevenlabsApiKey) {
      throw new Error("ElevenLabs API key is missing. Add it in Options, or switch to an OpenAI pipeline.");
    }
  } else if (settings.provider === "openai_claude") {
    if (!settings.anthropicApiKey) {
      throw new Error("Claude (Anthropic) API key is required for translation. Add it in Options.");
    }
    if (!settings.openaiApiKey) {
      throw new Error("OpenAI API key is missing. Add it in Options.");
    }
  } else if (settings.provider === "openai_only") {
    if (!settings.openaiApiKey) {
      throw new Error("OpenAI API key is missing. Add it in Options (Whisper + GPT use the same key).");
    }
  } else {
    throw new Error(
      "Unknown pipeline. Choose ElevenLabs + Claude, OpenAI Whisper + Claude, or OpenAI only in Options."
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

  const transcript = await choose_provider(blob, settings);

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
    
  }
}