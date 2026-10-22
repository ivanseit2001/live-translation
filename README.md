# LiveTranslate - Nanikore

A Chrome extension prototype for translating speech from the audio playing in a browser tab. The planned pipeline captures short audio chunks, transcribes them with ElevenLabs, translates the transcript with OpenRouter, and displays subtitles over the page.

> **Project status:** This repository is currently a prototype, not a ready-to-use live translator. The popup is a UI test, and the capture, transcription, translation, and subtitle-overlay pieces are not connected into a runnable extension yet. In particular, the manifest does not register a service worker, and some modules referenced by the worker are not present.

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

These steps describe the intended design; they are not all usable in the current prototype.

## Load the prototype in Chrome

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Select **Load unpacked** and choose this `live-translation` folder.
4. Open the extension popup to see the current test interface.

Loading the prototype does not enable live capture or translation. The current popup only demonstrates text entry and display in the popup itself.

## Development notes

- `manifest.json` defines the Chrome extension metadata and API host permissions.
- `backend/api.js` contains draft transcription and translation API helpers; its current provider wiring does not yet match the intended ElevenLabs + OpenRouter pipeline.
- `backend/storage.js` contains default settings and session-state helpers.
- `backend/worker.js` sketches the intended capture, transcription, and overlay coordination, but references modules and extension components not currently included in this folder.
- `popup/` contains the test popup.

Before using real API keys, finish wiring the service worker and required capture/overlay components, add a settings UI for provider, language, and key configuration, and verify each API request against the provider's current documentation. Do not commit API keys to source control.
