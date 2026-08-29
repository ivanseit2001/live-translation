/**
 * Cloud speech-to-text (ElevenLabs or OpenAI Whisper) + translation (Claude or OpenAI GPT).
 */

export async function transcribeAudio(blob, settings) {
  if (settings.provider === "openai_claude" || settings.provider === "openai_only") {
    return transcribeWithOpenAI(blob, settings);
  }
  return transcribeWithElevenLabs(blob, settings);
}

export async function transcribeWithOpenAI(blob, settings) {
  if (!settings.openaiApiKey) {
    throw new Error("OpenAI API key is missing. Add it in Options.");
  }

  const form = new FormData();
  const ext = blob.type.includes("mp4") || blob.type.includes("m4a") ? "m4a" : "webm";
  form.append("file", blob, `chunk.${ext}`);
  form.append("model", settings.whisperModel || "whisper-1");
  form.append("response_format", "json");
  if (settings.sourceLanguage && settings.sourceLanguage !== "auto") {
    form.append("language", settings.sourceLanguage);
  }

  const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${settings.openaiApiKey}`
    },
    body: form
  });

  if (!res.ok) {
    const detail = await safeText(res);
    throw new Error(`Whisper error (${res.status}): ${detail}`);
  }

  const data = await res.json();
  return (data.text || "").trim();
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

export async function translateText(text, settings) {
  const cleaned = (text || "").trim();
  if (!cleaned) return "";
  if (settings.provider === "openai_only") {
    return translateWithOpenAI(cleaned, settings);
  }
  return translateWithAnthropic(cleaned, settings);
}

async function translateWithOpenAI(text, settings) {
  if (!settings.openaiApiKey) {
    throw new Error("OpenAI API key is missing. Add it in Options.");
  }

  const model = settings.openaiModel || "gpt-4o-mini";
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${settings.openaiApiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 512,
      messages: [
        {
          role: "system",
          content:
            `You are a realtime subtitle translator. Translate the user's speech transcript into ${settings.targetLanguage}. ` +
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
        `OpenAI model not found: "${model}". Open Settings and set Translation model to a current ID such as gpt-4o-mini.`
      );
    }
    throw new Error(`OpenAI translation error (${res.status}): ${detail}`);
  }

  const data = await res.json();
  return (data.choices?.[0]?.message?.content || "").trim();
}

async function translateWithAnthropic(text, settings) {
  if (!settings.anthropicApiKey) {
    throw new Error("Anthropic API key missing. Add it in Options.");
  }

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": settings.anthropicApiKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: settings.anthropicModel || "claude-haiku-4-5",
      max_tokens: 512,
      temperature: 0.2,
      system:
        `You are a realtime subtitle translator. Translate the user's speech transcript into ${settings.targetLanguage}. ` +
        "Return ONLY the translation — no quotes, labels, or commentary. " +
        "Keep names and proper nouns. Preserve meaning; keep it concise for on-screen subtitles.",
      messages: [{ role: "user", content: text }]
    })
  });

  if (!res.ok) {
    const detail = await safeText(res);
    const model = settings.anthropicModel || "claude-haiku-4-5";
    if (res.status === 404) {
      throw new Error(
        `Claude model not found: "${model}". Open Settings and set Claude model to a current ID such as claude-haiku-4-5 (or claude-sonnet-4-5).`
      );
    }
    throw new Error(`Claude translation error (${res.status}): ${detail}`);
  }

  const data = await res.json();
  const parts = data.content || [];
  return parts
    .filter((p) => p.type === "text")
    .map((p) => p.text)
    .join("")
    .trim();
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
