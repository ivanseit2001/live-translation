/**This is the API handler for the LiveTranslate extension */
export async function choose_provider(blob, options) {
    if (options.provider==="openrouter") {
        return await transcribeOpenRouter(blob, options);
    }
    return await transcribeWithElevenLabs(blob, options);
}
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
export async function transcribeOpenRouter(blob, options) {
    if (!options.openrouterApiKey) {
        throw new Error("OpenRouter API key is missing. Add it in Options.");
    }
    const form= new FormData();
    const ext = blob.type.includes("mp4") || blob.type.includes("m4a") ? "m4a" : "webm";
    form.append("file", blob, `chunk.${ext}`);
    form.append("model", options.openrouterModel || "some-router"); //TODO: Replace with actual model name
    form.append("response_format", "json");
    if (options.sourceLanguage && options.sourceLanguage !== "auto") {
        form.append("language", options.sourceLanguage);
    }

    const res = await fetch("https://openrouter.ai/api/v1/audio/transcriptions", {
        method: "POST",
        headers: {
            "Authorization": `Bearer ${options.openrouterApiKey}`
        },
        body: form
    });
}

export async function transcribeOpenRouter(blob, options) {
        if (!options.openrouterApiKey) {
        throw new Error("OpenRouter API key is missing. Add it in Options.");
    }
}