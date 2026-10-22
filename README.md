# LiveTranslate - Nanikore

A Chrome extension prototype for translating speech from the audio playing in a browser tab. The planned pipeline captures short audio chunks, transcribes them with ElevenLabs, translates the transcript with OpenRouter, and displays subtitles over the page.

> **Project status:** This repository is a prototype. The popup can start and stop capturing audio from the active browser tab and shows the capture status. Transcription, translation, and the subtitle overlay are not connected to that capture flow yet, so this is not a ready-to-use live translator.

## API integrations

### ElevenLabs speech-to-text

The API helper sends audio chunks to the [ElevenLabs speech-to-text API](https://elevenlabs.io/docs/api-reference/speech-to-text) using `POST /v1/speech-to-text` and the `xi-api-key` header. The default model in the prototype is `scribe_v2`. A source language can be provided; otherwise, language detection is left automatic.

Create and manage keys at [ElevenLabs API keys](https://elevenlabs.io/app/settings/api-keys). API use may incur charges according to your account and plan.

### OpenRouter translation

OpenRouter is intended to translate the transcript text into the selected target language using a chat completion model. Choose a model available through your OpenRouter account; model availability and pricing depend on the selected provider.

Create and manage keys at [OpenRouter API keys](https://openrouter.ai/settings/keys). Check the [OpenRouter model catalog](https://openrouter.ai/models) for current models and pricing.

> **Implementation note:** The API helper is still a draft and does not yet match this intended provider split: it contains an OpenRouter transcription helper and an OpenAI translation helper. Wire the translation request to OpenRouter before treating this pipeline as functional.

## Intended workflow

1. Capture audio from the active browser tab.
2. Divide the audio into short chunks, using silence and duration limits to decide when to send each chunk.
3. Transcribe each chunk with ElevenLabs.
4. Translate the recognized text into the selected target language with OpenRouter.
5. Show the original and translated text in an on-page subtitle overlay.

Only tab-audio capture is currently available in this prototype; the transcription, translation, and subtitle steps are not yet wired up.

## Load the prototype in Chrome

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Select **Load unpacked** and choose this `live-translation` folder.
4. Open a regular website tab, play audio, then open the extension popup and select **Start capturing audio**. Select the button again to stop capture.

The popup reports whether audio capture is idle or active. Captured audio is not yet transcribed or translated.

## Development notes

- `manifest.json` defines the Chrome extension metadata, service worker, and API host permissions.
- `backend/worker.js` coordinates start/stop requests and keeps the current capture status.
- `backend/offscreen.js` captures and plays the active tab's audio while capture is enabled.
- `backend/api.js` contains draft transcription and translation API helpers; its current provider wiring does not yet match the intended ElevenLabs + OpenRouter pipeline.
- `backend/storage.js` contains default settings and session-state helpers.
- `popup/` contains the status display and audio capture control.

Before using real API keys, connect audio chunking, transcription, translation, and subtitle display to the capture flow; add a settings UI for provider, language, and key configuration; and verify each API request against the provider's current documentation. Do not commit API keys to source control.
