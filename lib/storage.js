/** Default settings stored in chrome.storage.sync */
export const DEFAULT_SETTINGS = {
  // Pipelines (STT + translation):
  //   elevenlabs_claude — ElevenLabs Scribe STT + Claude translation
  //   openai_claude     — OpenAI Whisper STT + Claude translation
  //   openai_only       — OpenAI Whisper STT + OpenAI GPT translation
  provider: "elevenlabs_claude",

  elevenlabsApiKey: "",
  elevenlabsModel: "scribe_v2",
  openaiApiKey: "",
  anthropicApiKey: "",
  openaiModel: "gpt-4o-mini",
  anthropicModel: "claude-haiku-4-5",
  whisperModel: "whisper-1",

  // Optional budgets (USD) for rough remaining-time estimates.
  // OpenAI/Claude regular keys cannot expose remaining balance to extensions.
  openaiBudgetUsd: 0,
  claudeBudgetUsd: 0,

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

const VALID_PROVIDERS = new Set(["elevenlabs_claude", "openai_claude", "openai_only"]);

const RETIRED_ANTHROPIC_MODELS = new Set([
  "claude-3-5-haiku-latest",
  "claude-3-5-haiku-20241022",
  "claude-3-haiku-20240307",
  "claude-3-5-sonnet-latest",
  "claude-3-5-sonnet-20241022",
  "claude-3-opus-20240229"
]);

export async function getSettings() {
  const stored = await chrome.storage.sync.get({
    ...DEFAULT_SETTINGS,
    // legacy fields from earlier builds
    translationProvider: null
  });

  const merged = { ...DEFAULT_SETTINGS, ...stored };

  // Migrate older provider values
  if (!VALID_PROVIDERS.has(merged.provider)) {
    if (merged.provider === "openai" || merged.translationProvider === "openai") {
      merged.provider = "openai_claude";
    } else if (
      merged.provider === "anthropic" ||
      merged.translationProvider === "anthropic"
    ) {
      // Old Claude-only (local Whisper) → prefer ElevenLabs + Claude
      merged.provider = "elevenlabs_claude";
    } else {
      merged.provider = DEFAULT_SETTINGS.provider;
    }
    chrome.storage.sync.set({ provider: merged.provider }).catch(() => {});
  }

  if (RETIRED_ANTHROPIC_MODELS.has(merged.anthropicModel)) {
    merged.anthropicModel = DEFAULT_SETTINGS.anthropicModel;
    chrome.storage.sync.set({ anthropicModel: merged.anthropicModel }).catch(() => {});
  }

  if (merged.position === "custom") {
    merged.overlayUseCustomPos = true;
  }

  return merged;
}

export function getSttProvider(settings) {
  return settings.provider === "elevenlabs_claude" ? "elevenlabs" : "openai";
}

export function usesClaude(settings) {
  return settings.provider === "elevenlabs_claude" || settings.provider === "openai_claude";
}

export function usesOpenAI(settings) {
  return settings.provider === "openai_claude" || settings.provider === "openai_only";
}

export function pipelineLabel(settings) {
  switch (settings.provider) {
    case "openai_only":
      return "OpenAI Whisper + GPT";
    case "openai_claude":
      return "OpenAI Whisper + Claude";
    case "elevenlabs_claude":
    default:
      return "ElevenLabs + Claude";
  }
}

export async function saveSettings(partial) {
  await chrome.storage.sync.set(partial);
}

const DEFAULT_SESSION = {
  active: false,
  tabId: null,
  status: "idle",
  lastError: null,
  lastDetail: null,
  audioMsProcessed: 0,
  chunksProcessed: 0,
  usageEstimate: null
};

export async function getSessionState() {
  const { session } = await chrome.storage.session.get({ session: DEFAULT_SESSION });
  return { ...DEFAULT_SESSION, ...session };
}

export async function setSessionState(partial) {
  const current = await getSessionState();
  const next = { ...current, ...partial };
  await chrome.storage.session.set({ session: next });
  return next;
}
