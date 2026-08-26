import { DEFAULT_SETTINGS, getSettings, saveSettings } from "../lib/storage.js";

const form = document.getElementById("settingsForm");
const saveStatus = document.getElementById("saveStatus");
const opacityValue = document.getElementById("opacityValue");
const preview = document.getElementById("preview");
const providerSelect = document.getElementById("provider");
const providerHint = document.getElementById("providerHint");
const openaiFields = document.getElementById("openaiFields");
const elevenlabsFields = document.getElementById("elevenlabsFields");
const claudeFields = document.getElementById("claudeFields");
const openaiTranslateModelField = document.getElementById("openaiTranslateModelField");
const openaiBudgetHint = document.getElementById("openaiBudgetHint");

const fields = [
  "provider",
  "elevenlabsApiKey",
  "elevenlabsModel",
  "openaiApiKey",
  "openaiModel",
  "anthropicApiKey",
  "anthropicModel",
  "whisperModel",
  "openaiBudgetUsd",
  "claudeBudgetUsd",
  "sourceLanguage",
  "targetLanguage",
  "silenceDelayMs",
  "minChunkMs",
  "maxChunkMs",
  "showOriginal",
  "fontSize",
  "fontColor",
  "fontFamily",
  "backgroundColor",
  "backgroundOpacity",
  "textAlign",
  "position",
  "overlayWidth",
  "maxLines",
  "lineSpacing",
  "padding",
  "borderRadius",
  "overlayOffset"
];

const numberFields = new Set([
  "silenceDelayMs",
  "minChunkMs",
  "maxChunkMs",
  "fontSize",
  "backgroundOpacity",
  "overlayWidth",
  "maxLines",
  "lineSpacing",
  "padding",
  "borderRadius",
  "overlayOffset",
  "openaiBudgetUsd",
  "claudeBudgetUsd"
]);

/** Kept across form reads so Save does not wipe an on-page drag position. */
let layoutMeta = {
  overlayUseCustomPos: false,
  overlayLeftPct: DEFAULT_SETTINGS.overlayLeftPct,
  overlayTopPct: DEFAULT_SETTINGS.overlayTopPct
};

async function load() {
  const settings = await getSettings();
  layoutMeta = {
    overlayUseCustomPos: Boolean(settings.overlayUseCustomPos) || settings.position === "custom",
    overlayLeftPct: Number(settings.overlayLeftPct) || DEFAULT_SETTINGS.overlayLeftPct,
    overlayTopPct: Number(settings.overlayTopPct) || DEFAULT_SETTINGS.overlayTopPct
  };

  for (const key of fields) {
    const el = document.getElementById(key);
    if (!el) continue;
    if (el.type === "checkbox") {
      el.checked = Boolean(settings[key]);
    } else if (key === "position") {
      el.value = layoutMeta.overlayUseCustomPos ? "custom" : settings.position || "bottom";
    } else {
      el.value = settings[key] ?? DEFAULT_SETTINGS[key];
    }
  }
  updateProviderUI();
  updatePreview();
}

function readForm() {
  const data = {};
  for (const key of fields) {
    const el = document.getElementById(key);
    if (!el) continue;
    if (el.type === "checkbox") {
      data[key] = el.checked;
    } else if (numberFields.has(key)) {
      data[key] = Number(el.value);
    } else {
      data[key] = el.value;
    }
  }

  if (data.position === "custom") {
    data.overlayUseCustomPos = true;
    data.overlayLeftPct = layoutMeta.overlayLeftPct;
    data.overlayTopPct = layoutMeta.overlayTopPct;
  } else {
    data.overlayUseCustomPos = false;
  }

  return data;
}

function updateProviderUI() {
  const provider = providerSelect.value;
  const usesOpenAI = provider === "openai_claude" || provider === "openai_only";
  const usesClaude = provider === "elevenlabs_claude" || provider === "openai_claude";
  const usesEleven = provider === "elevenlabs_claude";

  openaiFields.classList.toggle("is-hidden", !usesOpenAI);
  elevenlabsFields.classList.toggle("is-hidden", !usesEleven);
  claudeFields.classList.toggle("is-hidden", !usesClaude);
  openaiTranslateModelField.classList.toggle("is-hidden", provider !== "openai_only");

  if (provider === "openai_only") {
    providerHint.textContent =
      "Uses OpenAI Whisper for speech-to-text and GPT for translation. Only an OpenAI API key is required.";
    openaiBudgetHint.textContent =
      "Rough guess for Whisper + GPT (~$0.014 / stream min combined). Regular OpenAI keys cannot report remaining balance here.";
  } else if (provider === "openai_claude") {
    providerHint.textContent =
      "Uses OpenAI Whisper for speech-to-text, then Claude for translation. Needs OpenAI + Anthropic keys.";
    openaiBudgetHint.textContent =
      "Used for a rough Whisper “minutes left” guess (~$0.006 / audio min). Regular OpenAI keys cannot report remaining balance here.";
  } else {
    providerHint.textContent =
      "Uses ElevenLabs Scribe for speech-to-text, then Claude for translation. Needs ElevenLabs + Anthropic keys.";
  }
}

function hexToRgb(hex) {
  const raw = (hex || "#000000").replace("#", "");
  const full =
    raw.length === 3
      ? raw
          .split("")
          .map((c) => c + c)
          .join("")
      : raw.padEnd(6, "0").slice(0, 6);
  const n = parseInt(full, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function updatePreview() {
  const data = readForm();
  const { r, g, b } = hexToRgb(data.backgroundColor);
  const opacity = Math.min(1, Math.max(0, data.backgroundOpacity || 0));
  opacityValue.textContent = opacity.toFixed(2);

  preview.style.background = `rgba(${r}, ${g}, ${b}, ${opacity})`;
  preview.style.color = data.fontColor;
  preview.style.fontFamily = data.fontFamily;
  preview.style.fontSize = `${data.fontSize}px`;
  preview.style.textAlign = data.textAlign;
  preview.style.padding = `${data.padding}px`;
  preview.style.borderRadius = `${data.borderRadius}px`;
  preview.style.width = `${Math.min(98, Math.max(20, data.overlayWidth))}%`;

  const lines = preview.querySelectorAll(".preview-line");
  lines.forEach((line, idx) => {
    line.style.display = idx < data.maxLines ? "block" : "none";
    if (idx > 0) line.style.marginTop = `${data.lineSpacing}px`;
  });

  preview.querySelectorAll(".preview-original").forEach((el) => {
    el.style.display = data.showOriginal ? "block" : "none";
  });

  const wrap = preview.parentElement;
  if (data.position === "top") {
    wrap.style.placeItems = "start center";
  } else if (data.position === "custom") {
    wrap.style.placeItems = "center center";
  } else {
    wrap.style.placeItems = "end center";
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "sync") return;
  if (
    changes.overlayUseCustomPos ||
    changes.overlayLeftPct ||
    changes.overlayTopPct ||
    changes.overlayWidth ||
    changes.position
  ) {
    load().catch(() => {});
  }
});

form.addEventListener("input", updatePreview);
form.addEventListener("change", (e) => {
  if (e.target && e.target.id === "provider") updateProviderUI();
  updatePreview();
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const data = readForm();
  await saveSettings(data);
  saveStatus.textContent = "Saved";
  setTimeout(() => {
    if (saveStatus.textContent === "Saved") saveStatus.textContent = "";
  }, 1600);
});

document.getElementById("resetBtn").addEventListener("click", async () => {
  await saveSettings(DEFAULT_SETTINGS);
  await load();
  saveStatus.textContent = "Defaults restored";
  setTimeout(() => {
    if (saveStatus.textContent === "Defaults restored") saveStatus.textContent = "";
  }, 1600);
});

load();
