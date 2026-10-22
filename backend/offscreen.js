let stream = null;
let playback = null;

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "OFFSCREEN_PING") {
    sendResponse({ ok: true });
    return false;
  }

  if (message?.type === "OFFSCREEN_START") {
    startCapture(message.streamId)
      .then(() => sendResponse({ ok: true }))
      .catch((error) => {
        const text = error?.message || String(error);
        chrome.runtime.sendMessage({
          type: "OFFSCREEN_STATUS",
          status: "error",
          error: text
        }).catch(() => {});
        sendResponse({ ok: false, error: text });
      });
    return true;
  }

  if (message?.type === "OFFSCREEN_STOP") {
    stopCapture();
    sendResponse({ ok: true });
    return false;
  }

  return false;
});

async function startCapture(streamId) {
  stopCapture();
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        mandatory: {
          chromeMediaSource: "tab",
          chromeMediaSourceId: streamId
        }
      },
      video: false
    });

    playback = document.createElement("audio");
    playback.autoplay = true;
    playback.srcObject = stream;
    await playback.play();
    const activeStream = stream;
    activeStream.getTracks().forEach((track) => {
      track.addEventListener("ended", () => {
        if (stream !== activeStream) return;
        stopCapture();
        chrome.runtime.sendMessage({
          type: "OFFSCREEN_STATUS",
          status: "idle"
        }).catch(() => {});
      }, { once: true });
    });
  } catch (error) {
    stopCapture();
    throw error;
  }
}

function stopCapture() {
  playback?.pause();
  if (playback) playback.srcObject = null;
  playback = null;
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
}
