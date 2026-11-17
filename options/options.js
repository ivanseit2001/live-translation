import { getSettings, saveSettings } from "../backend/storage.js";

const form = document.getElementById("settingsForm");
const saveButton = document.getElementById("saveBtn");
const saveStatus = document.getElementById("saveStatus");
const opacityValue = document.getElementById("opacityValue");
const preview = document.getElementById("preview");

const fields = [
  "elevenlabsApiKey",
  "openrouterApiKey",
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
  overlayLeftPct: 10,
  overlayTopPct: 70
};

async function loadSettings() {
  const settings = await getSettings();
  layoutMeta = {
    overlayUseCustomPos: Boolean(settings.overlayUseCustomPos) || settings.position === "custom",
    overlayLeftPct: Number.isFinite(Number(settings.overlayLeftPct))
      ? Number(settings.overlayLeftPct)
      : 10,
    overlayTopPct: Number.isFinite(Number(settings.overlayTopPct))
      ? Number(settings.overlayTopPct)
      : 70
  };

  for (const key of fields) {
    const element = document.getElementById(key);
    if (element.type === "checkbox") {
      element.checked = Boolean(settings[key]);
    } else if (key === "position") {
      element.value = layoutMeta.overlayUseCustomPos ? "custom" : settings.position || "bottom";
    } else {
      element.value = settings[key] ?? "";
    }
  }

  updatePreview();
}

function readForm() {
  const data = {};
  for (const key of fields) {
    const element = document.getElementById(key);
    if (element.type === "checkbox") {
      data[key] = element.checked;
    } else if (numberFields.has(key)) {
      data[key] = Number(element.value);
    } else {
      data[key] = key.endsWith("ApiKey") ? element.value.trim() : element.value;
    }
  }

  data.overlayUseCustomPos = data.position === "custom";
  if (data.overlayUseCustomPos) {
    data.overlayLeftPct = layoutMeta.overlayLeftPct;
    data.overlayTopPct = layoutMeta.overlayTopPct;
  }
  return data;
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
form.addEventListener("change", updatePreview);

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
