/**This is the main entry point for the LiveTranslate extension */
// Take user input to choose the provider
// Capture the audio blob using Chrome Media Capture API
// Call the appropriate transcription function based on the provider
// Send the transcribed text back to the content script for display
// Allow user to stop the transcription process at any time

export async function fetchElevenLabsSubscription(blob, options) {
    const res = await fetch("https://api.elevenlabs.io/v1/user/subscription", {
    headers: { "xi-api-key": apiKey }
  });
  if (!res.ok) {
    const detail = await safeText(res);
    throw new Error(`ElevenLabs quota check failed (${res.status}): ${detail}`);
  }
  return res.json();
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