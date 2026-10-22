/**This file contains functions for managing storage and sessions */
//Default session state
const DEFAULT_SESSION = {
  active: false,
  tabId: null,
  status: "idle",
  lastError: null,
  lastDetail: null,
  audioMsProcessed: 0,
  chunksProcessed: 0
};
//Default settings
export const DEFAULT_SETTINGS = {
  // Pipelines (STT + translation):
  //   elevenlabs_openrouter — ElevenLabs Scribe STT + Claude translation
  //   openrouter_only    — OpenAI Whisper STT + Claude translation
  provider: "elevenlabs_openrouter",

  elevenlabsApiKey: "",
  elevenlabsModel: "scribe_v2",
  openrouterApiKey: "",
  openrouterModel: "",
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
  return settings.provider.split("_")[0];
}

export function getTranslationProvider(settings) {
  return settings.provider.split("_")[1];
}

export async function saveSettings(partial) {
  await chrome.storage.sync.set(partial);
}
export async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...stored };
}
//get update from session. Use default if session key not present
export async function getSessionState() {
  const { session } = await chrome.storage.session.get({ session: DEFAULT_SESSION });
  return { ...DEFAULT_SESSION, ...session };
}
//update the session state
export async function setSessionState(partial) {
  const current = await getSessionState();
  const next = { ...current, ...partial };
  await chrome.storage.session.set({ session: next });
  return next;
}