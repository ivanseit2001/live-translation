(() => {
  if (window.__liveTranslateOverlayInstalled) return;
  window.__liveTranslateOverlayInstalled = true;

  const ROOT_ID = "livetranslate-overlay-root";
  const MESSAGE_TYPE = "LIVE_TRANSLATION_OVERLAY";

  function ensureOverlay() {
    let root = document.getElementById(ROOT_ID);
    if (root) return root;

    root = document.createElement("div");
    root.id = ROOT_ID;
    root.hidden = true;
    root.innerHTML = `
      <section class="livetranslate-overlay" role="status" aria-live="polite">
        <span class="livetranslate-overlay-label">Live translation</span>
        <p class="livetranslate-overlay-text"></p>
        <button class="livetranslate-overlay-close" type="button" aria-label="Dismiss subtitle">&times;</button>
      </section>
    `;
    (document.documentElement || document.body).appendChild(root);

    root.querySelector(".livetranslate-overlay-close").addEventListener("click", () => {
      root.hidden = true;
    });

    return root;
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || message.type !== MESSAGE_TYPE) return;

    const root = ensureOverlay();
    if (message.action === "clear") {
      root.hidden = true;
    } else if (message.action === "show" && typeof message.text === "string") {
      root.querySelector(".livetranslate-overlay-text").textContent = message.text;
      root.hidden = !message.text.trim();
    }

    sendResponse({ ok: true });
  });
})();
