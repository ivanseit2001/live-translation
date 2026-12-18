const statusBadge = document.getElementById("statusBadge");
const statusText = document.getElementById("statusText");
const tabLabel = document.getElementById("tabLabel");
const errorText = document.getElementById("errorText");
const toggleBtn = document.getElementById("toggleBtn");
const buttonLabel = document.getElementById("buttonLabel");
const settingsBtn = document.getElementById("settingsBtn");

let session = { active: false, status: "idle", tabId: null, lastError: null };
let activeTab = null;
let busy = false;

settingsBtn.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

toggleBtn.addEventListener("click", async () => {
  if (busy) return;

  busy = true;
  toggleBtn.disabled = true;
  const shouldStop = session.active &&
    (!activeTab?.id || session.tabId === activeTab.id);
  setStatus(shouldStop ? "stopping" : "starting");
  clearError();

  try {
    if (!shouldStop) {
      // Ask only for the current site (not all URLs) so overlay injection is allowed.
      await ensureSiteAccess(activeTab);
    }
    const response = await chrome.runtime.sendMessage({
      type: shouldStop ? "STOP_CAPTURE" : "START_CAPTURE",
      tabId: activeTab?.id
    });
    if (!response?.ok) {
      throw new Error(response?.error || "The audio capture request failed.");
    }
    await refresh();
  } catch (error) {
    const message = error.message || String(error);
    showError(message);
    try {
      await refresh();
    } catch {
      session = { ...session, status: "error", lastError: message };
    }
  } finally {
    busy = false;
    render();
  }
});

/** Request optional host access for this tab's origin only (user gesture). */
async function ensureSiteAccess(tab) {
  if (!tab?.id || !tab.url) {
    throw new Error("No active tab found.");
  }

  let url;
  try {
    url = new URL(tab.url);
  } catch {
    throw new Error("Cannot capture this page. Open a normal site like YouTube or Twitch.");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Cannot capture this page. Open a normal site like YouTube or Twitch.");
  }

  const originPattern = `${url.origin}/*`;
  const already = await chrome.permissions.contains({ origins: [originPattern] });
  if (already) return;

  const granted = await chrome.permissions.request({ origins: [originPattern] });
  if (!granted) {
    throw new Error(
      "Site access is required to show subtitles on this page. Click Start again and allow access."
    );
  }
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "SESSION_UPDATED") refresh().catch(showConnectionError);
});

async function refresh() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTab = tab || null;

  const response = await chrome.runtime.sendMessage({ type: "GET_STATE" });
  if (!response?.ok) {
    throw new Error(response?.error || "Could not read the capture status.");
  }

  session = response.session || session;
  render();
}

function render() {
  const title = activeTab?.title ? truncate(activeTab.title, 48) : "No active tab";
  const isCurrentTabCapturing = session.active && session.tabId === activeTab?.id;
  const canStopCapture = session.active && (!activeTab?.id || isCurrentTabCapturing);
  const activeStatus = session.status || "listening";

  if (session.active) {
    tabLabel.textContent = isCurrentTabCapturing
      ? `${session.lastDetail || "Capturing audio"} · ${title}`
      : `Audio capture is active on another tab. Current tab: ${title}`;
  } else {
    tabLabel.textContent = activeTab?.url
      ? `Ready to capture audio from ${title}`
      : "Open a website tab to capture its audio.";
  }

  setStatus(session.active ? activeStatus : session.status || "idle");
  toggleBtn.classList.toggle("stop", canStopCapture);
  buttonLabel.textContent = canStopCapture
    ? "Stop capturing audio"
    : session.active
      ? "Capture this tab instead"
      : "Start capturing audio";
  toggleBtn.disabled = busy || (!activeTab?.id && !session.active);

  if (session.lastError) showError(session.lastError);
  else clearError();
}

function setStatus(status) {
  const labels = {
    idle: "Idle",
    starting: "Starting",
    listening: "Listening",
    capturing: "Capturing",
    loading_model: "Loading",
    transcribing: "Transcribing",
    translating: "Translating",
    processing: "Processing",
    stopping: "Stopping",
    error: "Error"
  };
  const displayStatus = labels[status] ? status : "idle";
  const styleStatus = displayStatus === "listening" ? "capturing" : displayStatus;
  statusBadge.className = `status-badge ${styleStatus}`;
  statusText.textContent = labels[displayStatus];
}

function showError(message) {
  errorText.textContent = message;
  errorText.hidden = false;
  setStatus("error");
}

function clearError() {
  errorText.textContent = "";
  errorText.hidden = true;
}

function showConnectionError(error) {
  showError(error.message || String(error));
  tabLabel.textContent = "Could not connect to the audio capture service.";
  toggleBtn.disabled = true;
}

function truncate(value, length) {
  return value.length > length ? `${value.slice(0, length - 1)}…` : value;
}

refresh().catch(showConnectionError);
