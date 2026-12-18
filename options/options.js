import { DEFAULT_SETTINGS, getSettings, saveSettings } from "../backend/storage.js";

const form = document.getElementById("settingsForm");
const saveButton = document.getElementById("saveBtn");
const resetButton = document.getElementById("resetBtn");
const saveStatus = document.getElementById("saveStatus");
const opacityValue = document.getElementById("opacityValue");
const preview = document.getElementById("preview");
const providerSelect = document.getElementById("provider");
const providerHint = document.getElementById("providerHint");
const elevenlabsFields = document.getElementById("elevenlabsFields");
const openrouterSttField = document.getElementById("openrouterSttField");

const fields = [
  "provider",
  "elevenlabsApiKey",
  "elevenlabsModel",
  "openrouterApiKey",
  "openrouterModel",
  "openrouterSttModel",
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
  "overlayOffset"
]);

let layoutMeta = {
  overlayUseCustomPos: false,
  overlayLeftPct: DEFAULT_SETTINGS.overlayLeftPct,
  overlayTopPct: DEFAULT_SETTINGS.overlayTopPct
};

async function loadSettings() {
  const settings = await getSettings();
  layoutMeta = {
    overlayUseCustomPos: Boolean(settings.overlayUseCustomPos) || settings.position === "custom",
    overlayLeftPct: Number.isFinite(Number(settings.overlayLeftPct))
      ? Number(settings.overlayLeftPct)
      : DEFAULT_SETTINGS.overlayLeftPct,
    overlayTopPct: Number.isFinite(Number(settings.overlayTopPct))
      ? Number(settings.overlayTopPct)
      : DEFAULT_SETTINGS.overlayTopPct
  };

  for (const key of fields) {
    const element = document.getElementById(key);
    if (!element) continue;
    if (element.type === "checkbox") {
      element.checked = Boolean(settings[key]);
    } else if (key === "position") {
      element.value = layoutMeta.overlayUseCustomPos ? "custom" : settings.position || "bottom";
    } else {
      element.value = settings[key] ?? DEFAULT_SETTINGS[key] ?? "";
    }
  }

  updateProviderUI();
  updatePreview();
}

function readForm() {
  const data = {};
  for (const key of fields) {
    const element = document.getElementById(key);
    if (!element) continue;
    if (element.type === "checkbox") {
      data[key] = element.checked;
    } else if (numberFields.has(key)) {
      data[key] = Number(element.value);
    } else if (key.endsWith("ApiKey") || key.endsWith("Model")) {
      data[key] = element.value.trim();
    } else {
      data[key] = element.value;
    }
  }

  if (!data.targetLanguage || !data.targetLanguage.trim()) {
    data.targetLanguage = DEFAULT_SETTINGS.targetLanguage;
  } else {
    data.targetLanguage = data.targetLanguage.trim();
  }
  if (!data.elevenlabsModel) {
    data.elevenlabsModel = DEFAULT_SETTINGS.elevenlabsModel;
  }
  if (!data.openrouterModel) {
    data.openrouterModel = DEFAULT_SETTINGS.openrouterModel;
  }
  if (!data.openrouterSttModel) {
    data.openrouterSttModel = DEFAULT_SETTINGS.openrouterSttModel;
  }

  data.overlayUseCustomPos = data.position === "custom";
  if (data.overlayUseCustomPos) {
    data.overlayLeftPct = layoutMeta.overlayLeftPct;
    data.overlayTopPct = layoutMeta.overlayTopPct;
  }
  return data;
}

function updateProviderUI() {
  const provider = providerSelect.value;
  const usesElevenLabs = provider === "elevenlabs_openrouter";

  elevenlabsFields.classList.toggle("is-hidden", !usesElevenLabs);
  openrouterSttField.classList.toggle("is-hidden", usesElevenLabs);

  if (usesElevenLabs) {
    providerHint.textContent =
      "Uses ElevenLabs Scribe for speech-to-text, then OpenRouter for translation. Needs ElevenLabs + OpenRouter keys.";
  } else {
    providerHint.textContent =
      "Uses OpenRouter for both speech-to-text and translation. Only an OpenRouter API key is required.";
  }
}

function hexToRgb(hex) {
  const raw = (hex || "#000000").replace("#", "");
  const full = raw.length === 3
    ? raw.split("").map((character) => character + character).join("")
    : raw.padEnd(6, "0").slice(0, 6);
  const value = Number.parseInt(full, 16);
  return {
    r: (value >> 16) & 255,
    g: (value >> 8) & 255,
    b: value & 255
  };
}

function updatePreview() {
  const data = readForm();
  const { r, g, b } = hexToRgb(data.backgroundColor);
  const opacity = Math.min(1, Math.max(0, Number(data.backgroundOpacity) || 0));

  opacityValue.textContent = opacity.toFixed(2);
  preview.style.backgroundColor = `rgba(${r}, ${g}, ${b}, ${opacity})`;
  preview.style.color = data.fontColor;
  preview.style.fontFamily = data.fontFamily;
  preview.style.fontSize = `${data.fontSize}px`;
  preview.style.textAlign = data.textAlign;
  preview.style.padding = `${data.padding}px`;
  preview.style.borderRadius = `${data.borderRadius}px`;
  preview.style.width = `${Math.min(98, Math.max(20, Number(data.overlayWidth) || 80))}%`;

  preview.querySelectorAll(".preview-line").forEach((line, index) => {
    line.style.display = index < data.maxLines ? "block" : "none";
    if (index > 0) line.style.marginTop = `${data.lineSpacing}px`;
  });
  preview.querySelectorAll(".preview-original").forEach((line) => {
    line.style.display = data.showOriginal ? "block" : "none";
  });

  const wrap = preview.parentElement;
  wrap.style.placeItems = data.position === "top"
    ? "start center"
    : data.position === "custom"
      ? "center center"
      : "end center";
}

form.addEventListener("input", updatePreview);
form.addEventListener("change", (event) => {
  if (event.target && event.target.id === "provider") {
    updateProviderUI();
  }
  updatePreview();
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  saveButton.disabled = true;
  saveStatus.textContent = "Saving…";
  saveStatus.classList.remove("error");

  try {
    await saveSettings(readForm());
    saveStatus.textContent = "Settings saved.";
  } catch (error) {
    saveStatus.textContent = `Could not save settings: ${error.message || String(error)}`;
    saveStatus.classList.add("error");
  } finally {
    saveButton.disabled = false;
  }
});

resetButton.addEventListener("click", async () => {
  saveStatus.classList.remove("error");
  try {
    await saveSettings(DEFAULT_SETTINGS);
    await loadSettings();
    saveStatus.textContent = "Defaults restored.";
  } catch (error) {
    saveStatus.textContent = `Could not reset settings: ${error.message || String(error)}`;
    saveStatus.classList.add("error");
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "sync") return;
  if (
    changes.overlayUseCustomPos ||
    changes.overlayLeftPct ||
    changes.overlayTopPct ||
    changes.overlayWidth ||
    changes.position
  ) {
    loadSettings().catch((error) => {
      saveStatus.textContent = `Could not reload settings: ${error.message || String(error)}`;
      saveStatus.classList.add("error");
    });
  }
});

loadSettings().catch((error) => {
  saveStatus.textContent = `Could not load settings: ${error.message || String(error)}`;
  saveStatus.classList.add("error");
});
