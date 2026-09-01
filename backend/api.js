/**This is the API handler for the LiveTranslate extension */
export async function choose_provider(blob, options) {
    if (options.provider==="openrouter_only") {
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
    form.append("model", options.openrouterModel || "openai/gpt-4o-transcribe");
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
  if (!res.ok) {
    const detail = await safeText(res);
    throw new Error(`STT error (${res.status}): ${detail}`);
  }

  const data = await res.json();
  return (data.text || "").trim();
}

export async function translateWithOpenAI(text, settings) {
  if (!settings.openaiApiKey) {
    throw new Error("OpenAI API key is missing. Add it in Options.");
  }

  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${settings.openaiApiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: settings.openaiModel || "gpt-4o",
      messages: [
        { role: "user", content: 
          `You are a realtime translation assistant. Translate the user's text to ${settings.targetLanguage}: ${text}.` +
          `Return only the translated text with proper punctuation and grammar. Do not include any commentary, quotes or labels`+
          `Keep names and proper nouns. Preserve meaning; keep it concise for on-screen subtitles.` },
          { role: "user", content: text }
      ]
    })
  });

  if (!res.ok) {
    const detail = await safeText(res);
    throw new Error(`Translation error (${res.status}): ${detail}`);
  }

  const data = await res.json();
  return (data.choices[0].message.content || "").trim();
}
