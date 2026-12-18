/** This file contains functions for managing storage and sessions. */

// Default session state
const DEFAULT_SESSION = {
  active: false,
  tabId: null,
  status: "idle",
  lastError: null,
  lastDetail: null,
  audioMsProcessed: 0,
  chunksProcessed: 0
};

// Default settings
export const DEFAULT_SETTINGS = {
  // Pipelines (STT + translation):
  //   elevenlabs_openrouter — ElevenLabs Scribe STT + OpenRouter translation
  //   openrouter_only       — OpenRouter STT + OpenRouter translation
  provider: "elevenlabs_openrouter",

  elevenlabsApiKey: "",
  elevenlabsModel: "scribe_v2",
  openrouterApiKey: "",
  openrouterModel: "openai/gpt-4o-mini",
  openrouterSttModel: "openai/gpt-4o-transcribe",
  whisperModel: "whisper-1",

  // Language
  sourceLanguage: "auto",
  targetLanguage: "English",

  // Capture / sentence timing
  silenceDelayMs: 900,
  minChunkMs: 1000,
  maxChunkMs: 8000,
  showOriginal: true,

  // Overlay display
  fontSize: 22,
  fontColor: "#FFFFFF",
  fontFamily: "Georgia, 'Times New Roman', serif",
  backgroundColor: "#000000",
  backgroundOpacity: 0.72,
  textAlign: "center",
  position: "bottom",
  overlayWidth: 80,
  // When true, overlayLeftPct / overlayTopPct place the box freely (set by on-page drag).
  overlayUseCustomPos: false,
  overlayLeftPct: 10,
  overlayTopPct: 70,
  maxLines: 3,
  lineSpacing: 8,
  padding: 14,
  borderRadius: 10,
  overlayOffset: 48
};

const VALID_PROVIDERS = new Set(["elevenlabs_openrouter", "openrouter_only"]);

export function getSttProvider(settings) {
  return (settings.provider || DEFAULT_SETTINGS.provider).split("_")[0];
}

export function getTranslationProvider(settings) {
  return (settings.provider || DEFAULT_SETTINGS.provider).split("_")[1];
}

export function pipelineLabel(settings) {
  return settings.provider === "openrouter_only"
    ? "OpenRouter only"
    : "ElevenLabs + OpenRouter";
}

export async function saveSettings(partial) {
  await chrome.storage.sync.set(partial);
}

export async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  const merged = { ...DEFAULT_SETTINGS, ...stored };

  if (!VALID_PROVIDERS.has(merged.provider)) {
    merged.provider = DEFAULT_SETTINGS.provider;
    chrome.storage.sync.set({ provider: merged.provider }).catch(() => {});
  }

  if (!merged.openrouterModel || !String(merged.openrouterModel).trim()) {
    merged.openrouterModel = DEFAULT_SETTINGS.openrouterModel;
  }

  if (merged.position === "custom") {
    merged.overlayUseCustomPos = true;
  }

  return merged;
}

// Get update from session. Use default if session key not present.
export async function getSessionState() {
  const { session } = await chrome.storage.session.get({ session: DEFAULT_SESSION });
  return { ...DEFAULT_SESSION, ...session };
}

// Update the session state
export async function setSessionState(partial) {
  const current = await getSessionState();
  const next = { ...current, ...partial };
  await chrome.storage.session.set({ session: next });
  return next;
}
