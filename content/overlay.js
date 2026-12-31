(() => {
  if (window.__rtsOverlayInstalled) {
    return;
  }
  window.__rtsOverlayInstalled = true;

  const ROOT_ID = "rts-overlay-root";
  const LAYOUT_KEYS = new Set([
    "overlayWidth",
    "overlayUseCustomPos",
    "overlayLeftPct",
    "overlayTopPct",
    "position",
    "overlayOffset"
  ]);

  let lines = [];
  let idleMessage = "";
  let interacting = false;
  let persistTimer = null;
  let dragState = null;

  let settings = {
    fontSize: 22,
    fontColor: "#FFFFFF",
    fontFamily: "Georgia, 'Times New Roman', serif",
    backgroundColor: "#000000",
    backgroundOpacity: 0.72,
    textAlign: "center",
    position: "bottom",
    overlayWidth: 80,
    overlayUseCustomPos: false,
    overlayLeftPct: 10,
    overlayTopPct: 70,
    maxLines: 3,
    lineSpacing: 8,
    padding: 14,
    borderRadius: 10,
    overlayOffset: 48,
    showOriginal: true
  };

  function ensureRoot() {
    let root = document.getElementById(ROOT_ID);
    if (root) return root;

    root = document.createElement("div");
    root.id = ROOT_ID;
    root.className = "rts-pos-bottom";
    root.innerHTML = `
      <div class="rts-panel">
        <div class="rts-chrome" aria-hidden="true">
          <span class="rts-drag-hint">Drag to move</span>
          <span class="rts-resize-hint">↔ width</span>
        </div>
        <div class="rts-lines"></div>
        <div class="rts-resize" title="Drag to adjust width"></div>
      </div>
    `;

    // Inline critical styles so the overlay still shows if CSS injection fails.
    Object.assign(root.style, {
      all: "initial",
      position: "fixed",
      left: "50%",
      transform: "translateX(-50%)",
      zIndex: "2147483646",
      pointerEvents: "none",
      boxSizing: "border-box"
    });

    (document.documentElement || document.body).appendChild(root);
    bindInteractions(root);
    applySettings(settings);
    return root;
  }

  function hexToRgb(hex) {
    const raw = (hex || "#000000").replace("#", "");
    const full =
      raw.length === 3
        ? raw
            .split("")
            .map((c) => c + c)
            .join("")
        : raw.padEnd(6, "0").slice(0, 6);
    const n = parseInt(full, 16);
    return {
      r: (n >> 16) & 255,
      g: (n >> 8) & 255,
      b: n & 255
    };
  }

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  function applySettings(next) {
    if (!next) return;
    if (interacting) {
      const rest = {};
      for (const [key, value] of Object.entries(next)) {
        if (!LAYOUT_KEYS.has(key)) rest[key] = value;
      }
      settings = { ...settings, ...rest };
    } else {
      settings = { ...settings, ...next };
    }

    const root = ensureRoot();
    const panel = root.querySelector(".rts-panel");
    const { r, g, b } = hexToRgb(settings.backgroundColor);
    const opacity = Math.min(1, Math.max(0, Number(settings.backgroundOpacity) || 0));
    const widthVw = clamp(Number(settings.overlayWidth) || 80, 20, 98);

    root.style.setProperty("--rts-offset", `${settings.overlayOffset}px`);
    root.style.setProperty("--rts-width", `${widthVw}vw`);
    root.style.setProperty("--rts-padding", `${settings.padding}px`);
    root.style.setProperty("--rts-radius", `${settings.borderRadius}px`);
    root.style.setProperty("--rts-bg", `rgba(${r}, ${g}, ${b}, ${opacity})`);
    root.style.setProperty("--rts-color", settings.fontColor);
    root.style.setProperty("--rts-font", settings.fontFamily);
    root.style.setProperty("--rts-size", `${settings.fontSize}px`);
    root.style.setProperty("--rts-align", settings.textAlign);
    root.style.setProperty("--rts-gap", `${settings.lineSpacing}px`);

    if (panel) {
      Object.assign(panel.style, {
        width: `${widthVw}vw`,
        maxWidth: "none",
        margin: "0",
        padding: `${settings.padding}px`,
        borderRadius: `${settings.borderRadius}px`,
        background: `rgba(${r}, ${g}, ${b}, ${opacity})`,
        color: settings.fontColor,
        fontFamily: settings.fontFamily,
        fontSize: `${settings.fontSize}px`,
        lineHeight: "1.35",
        textAlign: settings.textAlign,
        boxShadow: "0 8px 28px rgba(0,0,0,0.35)",
        pointerEvents: "auto",
        cursor: "grab",
        position: "relative",
        boxSizing: "border-box"
      });
    }

    applyLayout(root);
    render();
  }

  function applyLayout(root) {
    const widthVw = clamp(Number(settings.overlayWidth) || 80, 20, 98);
    root.classList.remove("rts-pos-top", "rts-pos-bottom", "rts-pos-custom");

    if (settings.overlayUseCustomPos) {
      const left = clamp(Number(settings.overlayLeftPct) || 0, 0, 100 - widthVw);
      const top = clamp(Number(settings.overlayTopPct) || 0, 0, 92);
      root.classList.add("rts-pos-custom");
      Object.assign(root.style, {
        left: `${left}vw`,
        top: `${top}vh`,
        right: "auto",
        bottom: "auto",
        transform: "none"
      });
      return;
    }

    root.classList.add(settings.position === "top" ? "rts-pos-top" : "rts-pos-bottom");
    Object.assign(root.style, {
      left: "50%",
      transform: "translateX(-50%)",
      right: "auto",
      bottom: settings.position === "bottom" ? `${settings.overlayOffset}px` : "auto",
      top: settings.position === "top" ? `${settings.overlayOffset}px` : "auto"
    });
  }

  function schedulePersist() {
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      persistTimer = null;
      chrome.storage.sync
        .set({
          overlayUseCustomPos: Boolean(settings.overlayUseCustomPos),
          overlayLeftPct: Number(settings.overlayLeftPct) || 0,
          overlayTopPct: Number(settings.overlayTopPct) || 0,
          overlayWidth: clamp(Number(settings.overlayWidth) || 80, 20, 98),
          position: settings.overlayUseCustomPos ? "custom" : settings.position
        })
        .catch(() => {});
    }, 120);
  }

  function bindInteractions(root) {
    const panel = root.querySelector(".rts-panel");
    if (!panel || panel.dataset.rtsBound === "1") return;
    panel.dataset.rtsBound = "1";

    panel.addEventListener("pointerdown", (e) => {
      if (e.button != null && e.button !== 0) return;
      const resizeEl = e.target.closest(".rts-resize");
      const rect = panel.getBoundingClientRect();

      interacting = true;
      root.classList.add("rts-interacting");

      if (resizeEl) {
        dragState = {
          mode: "resize",
          pointerId: e.pointerId,
          startX: e.clientX,
          startWidthPx: rect.width,
          startLeftPx: rect.left
        };
        panel.style.cursor = "ew-resize";
      } else {
        dragState = {
          mode: "move",
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          origLeftPx: rect.left,
          origTopPx: rect.top
        };
        panel.style.cursor = "grabbing";
      }

      try {
        panel.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      e.preventDefault();
      e.stopPropagation();
    });

    panel.addEventListener("pointermove", (e) => {
      if (!dragState || dragState.pointerId !== e.pointerId) return;
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);

      if (dragState.mode === "move") {
        const leftPx = dragState.origLeftPx + (e.clientX - dragState.startX);
        const topPx = dragState.origTopPx + (e.clientY - dragState.startY);
        const widthVw = clamp(Number(settings.overlayWidth) || 80, 20, 98);
        settings.overlayUseCustomPos = true;
        settings.overlayLeftPct = clamp((leftPx / vw) * 100, 0, 100 - widthVw);
        settings.overlayTopPct = clamp((topPx / vh) * 100, 0, 92);
        applyLayout(root);
      } else {
        const delta = e.clientX - dragState.startX;
        const nextWidthPx = dragState.startWidthPx + delta;
        const widthVw = clamp((nextWidthPx / vw) * 100, 20, 98);
        settings.overlayWidth = Math.round(widthVw * 10) / 10;

        if (!settings.overlayUseCustomPos) {
          settings.overlayUseCustomPos = true;
          settings.overlayLeftPct = clamp((dragState.startLeftPx / vw) * 100, 0, 100 - widthVw);
          settings.overlayTopPct = clamp((panel.getBoundingClientRect().top / vh) * 100, 0, 92);
        } else {
          settings.overlayLeftPct = clamp(
            Number(settings.overlayLeftPct) || 0,
            0,
            100 - widthVw
          );
        }

        root.style.setProperty("--rts-width", `${settings.overlayWidth}vw`);
        panel.style.width = `${settings.overlayWidth}vw`;
        applyLayout(root);
      }

      e.preventDefault();
      e.stopPropagation();
    });

    const endInteraction = (e) => {
      if (!dragState || (e && dragState.pointerId !== e.pointerId)) return;
      dragState = null;
      interacting = false;
      root.classList.remove("rts-interacting");
      panel.style.cursor = "grab";
      schedulePersist();
    };

    panel.addEventListener("pointerup", endInteraction);
    panel.addEventListener("pointercancel", endInteraction);
  }

  function render() {
    const root = ensureRoot();
    const list = root.querySelector(".rts-lines");
    const max = Math.max(1, Number(settings.maxLines) || 3);
    const visible = lines.slice(-max);

    if (visible.length === 0) {
      if (idleMessage) {
        root.classList.remove("rts-hidden");
        root.style.display = "block";
        list.innerHTML = `<div class="rts-line rts-idle"><span class="rts-translation">${escapeHtml(
          idleMessage
        )}</span></div>`;
        return;
      }
      root.classList.add("rts-hidden");
      root.style.display = "none";
      list.innerHTML = "";
      return;
    }

    root.classList.remove("rts-hidden");
    root.style.display = "block";
    list.innerHTML = visible
      .map((entry) => {
        const translation = escapeHtml(entry.translation || "");
        const original =
          settings.showOriginal && entry.original
            ? `<span class="rts-original">${escapeHtml(entry.original)}</span>`
            : "";
        const pendingClass = entry.pending ? " rts-pending" : "";
        const pendingStyle = entry.pending ? ' style="opacity:0.72;font-style:italic;"' : "";
        return `<div class="rts-line${pendingClass}" data-id="${escapeAttr(entry.id)}">
          <span class="rts-translation"${pendingStyle}>${translation}</span>
          ${original}
        </div>`;
      })
      .join("");
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function escapeAttr(str) {
    return escapeHtml(str).replace(/'/g, "&#39;");
  }

  function pushEntry(entry) {
    idleMessage = "";
    lines.push(entry);
    const max = Math.max(1, Number(settings.maxLines) || 3);
    if (lines.length > max) {
      lines = lines.slice(-max);
    }
    render();
  }

  function updateEntry(entry) {
    if (!entry?.id) return;
    const target = lines.find((item) => item.id === entry.id);
    if (!target) return;
    Object.assign(target, entry);
    render();
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    switch (message?.type) {
      case "OVERLAY_RESET":
        lines = [];
        idleMessage = message.idleMessage || "Listening for speech…";
        if (message.settings) applySettings(message.settings);
        else render();
        sendResponse({ ok: true });
        break;
      case "OVERLAY_PUSH":
        if (message.settings) applySettings(message.settings);
        pushEntry(message.entry);
        sendResponse({ ok: true });
        break;
      case "OVERLAY_UPDATE":
        if (message.settings) applySettings(message.settings);
        updateEntry(message.entry);
        sendResponse({ ok: true });
        break;
      case "OVERLAY_STYLE":
        if (message.settings) applySettings(message.settings);
        sendResponse({ ok: true });
        break;
      case "OVERLAY_STATUS":
        if (!lines.length) {
          idleMessage = message.text || "Listening for speech…";
          render();
        }
        sendResponse({ ok: true });
        break;
      case "OVERLAY_CLEAR":
        lines = [];
        idleMessage = "";
        render();
        sendResponse({ ok: true });
        break;
      case "OVERLAY_PING":
        sendResponse({ ok: true, installed: true });
        break;
      default:
        break;
    }
    return false;
  });
})();
