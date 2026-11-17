import { getSettings, saveSettings } from "../backend/storage.js";

const form = document.getElementById("settingsForm");
const saveButton = document.getElementById("saveBtn");
const saveStatus = document.getElementById("saveStatus");
const elevenlabsApiKey = document.getElementById("elevenlabsApiKey");
const openrouterApiKey = document.getElementById("openrouterApiKey");
const silenceDelayMs = document.getElementById("silenceDelayMs");
const minChunkMs = document.getElementById("minChunkMs");
const maxChunkMs = document.getElementById("maxChunkMs");

async function loadSettings() {
  const settings = await getSettings();
  elevenlabsApiKey.value = settings.elevenlabsApiKey || "";
  openrouterApiKey.value = settings.openrouterApiKey || "";
  silenceDelayMs.value = settings.silenceDelayMs;
  minChunkMs.value = settings.minChunkMs;
  maxChunkMs.value = settings.maxChunkMs;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  saveButton.disabled = true;
  saveStatus.textContent = "Saving…";
  saveStatus.classList.remove("error");

  try {
    await saveSettings({
      elevenlabsApiKey: elevenlabsApiKey.value.trim(),
      openrouterApiKey: openrouterApiKey.value.trim(),
      silenceDelayMs: Number(silenceDelayMs.value),
      minChunkMs: Number(minChunkMs.value),
      maxChunkMs: Number(maxChunkMs.value)
    });
    saveStatus.textContent = "Settings saved.";
  } catch (error) {
    saveStatus.textContent = `Could not save API keys: ${error.message || String(error)}`;
    saveStatus.classList.add("error");
  } finally {
    saveButton.disabled = false;
  }
});

loadSettings().catch((error) => {
  saveStatus.textContent = `Could not load API keys: ${error.message || String(error)}`;
  saveStatus.classList.add("error");
});