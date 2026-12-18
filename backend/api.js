/**
 * Cloud speech-to-text (ElevenLabs or OpenRouter) + translation (OpenRouter).
 */

import { getSttProvider } from "./storage.js";

const DEFAULT_OPENROUTER_TRANSLATE_MODEL = "openai/gpt-4o-mini";
const DEFAULT_OPENROUTER_STT_MODEL = "openai/gpt-4o-transcribe";

export async function transcribeAudio(blob, settings) {
  const sttProvider = getSttProvider(settings);
  if (sttProvider === "openrouter") {
    return transcribeOpenRouter(blob, settings);
  }
  return transcribeWithElevenLabs(blob, settings);
}

// Backwards-compatible alias for earlier drafts.
export const choose_provider = transcribeAudio;

export async function transcribeWithElevenLabs(blob, settings) {
  if (!settings.elevenlabsApiKey) {
    throw new Error("ElevenLabs API key is missing. Add it in Options.");
  }

  const form = new FormData();
  const ext = blob.type.includes("mp4") || blob.type.includes("m4a") ? "m4a" : "webm";
  form.append("file", blob, `chunk.${ext}`);
  form.append("model_id", settings.elevenlabsModel || "scribe_v2");
  // Keep payloads small/fast for realtime chunks
  form.append("timestamps_granularity", "none");
  form.append("tag_audio_events", "false");
  form.append("diarize", "false");
  if (settings.sourceLanguage && settings.sourceLanguage !== "auto") {
    form.append("language_code", settings.sourceLanguage);
  }

  const res = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
    method: "POST",
    headers: {
      "xi-api-key": settings.elevenlabsApiKey
    },
    body: form
  });

  if (!res.ok) {
    const detail = await safeText(res);
    throw new Error(`ElevenLabs STT error (${res.status}): ${detail}`);
  }

  const data = await res.json();
  // Batch Scribe returns { text, language_code, words?, ... }
  return (data.text || data.transcription || "").trim();
}

export async function transcribeOpenRouter(blob, settings) {
  if (!settings.openrouterApiKey) {
    throw new Error("OpenRouter API key is missing. Add it in Options.");
  }

  const model =
    (settings.openrouterSttModel || "").trim() ||
    (settings.whisperModel?.includes("/") ? settings.whisperModel.trim() : "") ||
    DEFAULT_OPENROUTER_STT_MODEL;

  const form = new FormData();
  const ext = blob.type.includes("mp4") || blob.type.includes("m4a") ? "m4a" : "webm";
  form.append("file", blob, `chunk.${ext}`);
  form.append("model", model);
  form.append("response_format", "json");
  if (settings.sourceLanguage && settings.sourceLanguage !== "auto") {
    form.append("language", settings.sourceLanguage);
  }

  const res = await fetch("https://openrouter.ai/api/v1/audio/transcriptions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${settings.openrouterApiKey}`,
      "X-Title": "LiveTranslate - Nanikore"
    },
    body: form
  });

  if (!res.ok) {
    const detail = await safeText(res);
    throw new Error(`OpenRouter STT error (${res.status}): ${detail}`);
  }

  const data = await res.json();
  return (data.text || "").trim();
}

export async function translateText(text, settings) {
  const cleaned = (text || "").trim();
  if (!cleaned) return "";
  return translateWithOpenRouter(cleaned, settings);
}

export async function translateWithOpenRouter(text, settings) {
  if (!settings.openrouterApiKey) {
    throw new Error("OpenRouter API key is missing. Add it in Options.");
  }

  const model = (settings.openrouterModel || "").trim() || DEFAULT_OPENROUTER_TRANSLATE_MODEL;
  const targetLanguage = (settings.targetLanguage || "").trim() || "English";

  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${settings.openrouterApiKey}`,
      "Content-Type": "application/json",
      "X-Title": "LiveTranslate - Nanikore"
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 512,
      messages: [
        {
          role: "system",
          content:
            `You are a realtime subtitle translator. Translate the user's speech transcript into ${targetLanguage}. ` +
            "Return ONLY the translation — no quotes, labels, or commentary. " +
            "Keep names and proper nouns. Preserve meaning; keep it concise for on-screen subtitles."
        },
        { role: "user", content: text }
      ]
    })
  });

  if (!res.ok) {
    const detail = await safeText(res);
    if (res.status === 404) {
      throw new Error(
        `OpenRouter model not found: "${model}". Open Settings and set a valid OpenRouter model ID.`
      );
    }
    throw new Error(`OpenRouter translation error (${res.status}): ${detail}`);
  }

  const data = await res.json();
  return (data.choices?.[0]?.message?.content || "").trim();
}

async function safeText(res) {
  try {
    const j = await res.json();
    return j.detail?.message || j.detail || j.error?.message || JSON.stringify(j);
  } catch {
    try {
      return await res.text();
    } catch {
      return res.statusText || "unknown error";
    }
  }
}
