const statusBadge = document.getElementById("statusBadge");
const tabLabel = document.getElementById("tabLabel");
const errorText = document.getElementById("errorText");
const toggleBtn = document.getElementById("toggleBtn");
const optionsLink = document.getElementById("optionsLink");
const usageLabel = document.getElementById("usageLabel");
const usageDetail = document.getElementById("usageDetail");
const refreshUsageBtn = document.getElementById("refreshUsageBtn");

let session = { active: false, status: "idle", tabId: null, lastError: null };
let activeTab = null;

optionsLink.addEventListener("click", (e) => {
  e.preventDefault();
  chrome.runtime.openOptionsPage();
});

refreshUsageBtn.addEventListener("click", async () => {
  refreshUsageBtn.disabled = true;
  usageLabel.textContent = "Checking…";
  try {
    const res = await chrome.runtime.sendMessage({ type: "REFRESH_USAGE" });
    if (!res?.ok) throw new Error(res?.error || "Usage check failed");
    applyUsage(res.usageEstimate);
  } catch (err) {
    usageLabel.textContent = "Quota check failed";
    usageDetail.textContent = err.message || String(err);
  } finally {
    refreshUsageBtn.disabled = false;
  }
});

toggleBtn.addEventListener("click", async () => {
  toggleBtn.disabled = true;
  try {
    if (session.active) {
      const res = await chrome.runtime.sendMessage({ type: "STOP_CAPTURE" });
      if (!res?.ok) throw new Error(res?.error || "Failed to stop");
    } else {
      // Ask only for the current site (not all URLs) so Chrome review stays narrow.
      await ensureSiteAccess(activeTab);
      const res = await chrome.runtime.sendMessage({
        type: "START_CAPTURE",
        tabId: activeTab?.id
      });
      if (!res?.ok) throw new Error(res?.error || "Failed to start");
    }
    await refresh();
  } catch (err) {
    showError(err.message || String(err));
  } finally {
    toggleBtn.disabled = false;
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

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "SESSION_UPDATED") refresh();
});

async function refresh() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTab = tab || null;

  const res = await chrome.runtime.sendMessage({ type: "GET_STATE" });
  session = res?.session || session;

  const title = activeTab?.title ? truncate(activeTab.title, 48) : "No active tab";
  const status = session.active ? session.status || "listening" : "idle";

  if (session.active && session.lastDetail) {
    tabLabel.textContent = session.lastDetail;
  } else {
    tabLabel.textContent = session.active
      ? `Capturing tab audio · ${title}`
      : `Ready on: ${title}`;
  }

  statusBadge.textContent = labelForStatus(status);
  statusBadge.className = `badge ${statusClass(status)}`;

  toggleBtn.textContent = session.active ? "Stop translation" : "Start on this tab";
  toggleBtn.classList.toggle("stop", session.active);

  if (session.lastError) showError(session.lastError);
  else hideError();

  if (session.usageEstimate) {
    applyUsage(session.usageEstimate);
  } else {
    usageLabel.textContent = "Tap Refresh for estimate";
    usageDetail.textContent =
      "ElevenLabs can report credits. For OpenAI/Claude, set optional budgets in Settings.";
  }
}

function applyUsage(estimate) {
  if (!estimate) return;
  usageLabel.textContent = estimate.label || "No estimate";
  usageDetail.textContent = estimate.detail || "";
}

function labelForStatus(status) {
  switch (status) {
    case "listening":
      return "Listening";
    case "loading_model":
      return "Loading model";
    case "transcribing":
      return "Transcribing";
    case "translating":
      return "Translating";
    case "processing":
      return "Processing";
    case "error":
      return "Error";
    case "idle":
    default:
      return "Idle";
  }
}

function statusClass(status) {
  if (status === "listening") return "listening";
  if (status === "loading_model") return "processing";
  if (status === "error") return "error";
  if (status === "idle") return "idle";
  return status;
}

function showError(msg) {
  errorText.textContent = msg;
  errorText.classList.remove("hidden");
}

function hideError() {
  errorText.textContent = "";
  errorText.classList.add("hidden");
}

function truncate(str, n) {
  return str.length > n ? `${str.slice(0, n - 1)}…` : str;
}

refresh()
  .then(() => chrome.runtime.sendMessage({ type: "REFRESH_USAGE" }).catch(() => null))
  .then((res) => {
    if (res?.usageEstimate) applyUsage(res.usageEstimate);
  })
  .catch((err) => showError(err.message || String(err)));
