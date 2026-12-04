(() => {
  const hasBrowser = typeof browser !== "undefined" && browser && browser.runtime;
  const ext = hasBrowser ? browser : chrome;

  let hostEl = null;
  let shadowRoot = null;
  let autoHideTimer = null;
  let lastHoverHref = "";
  let hoverDebounceTimer = null;

  function sendRuntimeMessage(msg) {
    if (hasBrowser) {
      return browser.runtime.sendMessage(msg).catch(() => null);
    }
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(msg, (res) => {
        if (chrome.runtime.lastError) resolve(null);
        else resolve(res);
      });
    });
  }

  function ensureShadowHost() {
    if (hostEl && document.documentElement.contains(hostEl) && shadowRoot) {
      return shadowRoot;
    }
    hostEl = document.getElementById("zen-cleanlink-toast-host");
    if (!hostEl) {
      hostEl = document.createElement("div");
      hostEl.id = "zen-cleanlink-toast-host";
      (document.body || document.documentElement).appendChild(hostEl);
    }
    shadowRoot = hostEl.shadowRoot || hostEl.attachShadow({ mode: "open" });
    return shadowRoot;
  }

  function clearAutoHide() {
    if (autoHideTimer) {
      clearTimeout(autoHideTimer);
      autoHideTimer = null;
    }
  }

  function removeToast() {
    clearAutoHide();
    if (hostEl && hostEl.parentNode) {
      hostEl.parentNode.removeChild(hostEl);
    }
    hostEl = null;
    shadowRoot = null;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  async function copyTextFallback(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {}
    }
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    (document.body || document.documentElement).appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (_) {}
    ta.remove();
    return ok;
  }

  function getStyles() {
    return `
      * {
        box-sizing: border-box;
        margin: 0;
        padding: 0;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      .cl-card {
        pointer-events: auto;
        width: 355px;
        background: #1a1b26;
        color: #c0caf5;
        border: 1px solid #2f3549;
        border-left: 4px solid #9ece6a;
        border-radius: 8px;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.72);
        padding: 11px 12px;
        font-size: 11.5px;
        line-height: 1.4;
        animation: clSlideIn 0.14s ease-out;
      }
      .cl-card.warn { border-left-color: #e0af68; }
      @keyframes clSlideIn {
        from { opacity: 0; transform: translateY(-8px); }
        to { opacity: 1; transform: translateY(0); }
      }
      .hdr {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 7px;
      }
      .brand {
        display: flex;
        align-items: center;
        gap: 6px;
        font-weight: 600;
        font-size: 12px;
        color: #c0caf5;
      }
      .badge {
        padding: 1px 6px;
        border-radius: 4px;
        font-size: 10px;
        font-weight: 700;
        background: rgba(158, 206, 106, 0.18);
        color: #9ece6a;
        border: 1px solid rgba(158, 206, 106, 0.4);
      }
      .badge.orange {
        background: rgba(224, 175, 104, 0.2);
        color: #e0af68;
        border-color: rgba(224, 175, 104, 0.45);
      }
      .close-btn {
        background: transparent;
        border: none;
        color: #565f89;
        cursor: pointer;
        font-size: 13px;
        padding: 2px 5px;
        border-radius: 4px;
      }
      .close-btn:hover { background: #24283b; color: #c0caf5; }
      .lbl {
        font-size: 10px;
        font-weight: 600;
        color: #a9b1d6;
        text-transform: uppercase;
        margin-bottom: 2px;
      }
      .url-box {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 10.5px;
        background: #16161e;
        border: 1px solid #2f3549;
        border-radius: 4px;
        padding: 4px 7px;
        margin-bottom: 6px;
        word-break: break-all;
        max-height: 48px;
        overflow-y: auto;
      }
      .url-box.orig { color: #565f89; text-decoration: line-through; }
      .url-box.clean { color: #7aa2f7; border-color: rgba(122, 162, 247, 0.4); }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin-bottom: 7px;
      }
      .chip {
        background: rgba(247, 118, 142, 0.15);
        color: #f7768e;
        border: 1px solid rgba(247, 118, 142, 0.4);
        border-radius: 4px;
        padding: 1px 6px;
        font-family: ui-monospace, monospace;
        font-size: 10px;
        font-weight: 600;
      }
      .chip.unwrap {
        background: rgba(224, 175, 104, 0.18);
        color: #e0af68;
        border-color: rgba(224, 175, 104, 0.45);
      }
      .actions {
        display: flex;
        justify-content: flex-end;
        gap: 5px;
        margin-top: 6px;
      }
      .btn {
        background: #24283b;
        color: #c0caf5;
        border: 1px solid #3b4261;
        border-radius: 4px;
        padding: 4px 8px;
        font-size: 10.5px;
        font-weight: 500;
        cursor: pointer;
      }
      .btn:hover { background: #283457; border-color: #7aa2f7; color: #c0caf5; }
      .btn.primary {
        background: #283457;
        border-color: #7aa2f7;
        color: #c0caf5;
        font-weight: 600;
      }
      .btn.primary:hover { background: #33467c; }
    `;
  }

  function renderLoading(originalUrl) {
    clearAutoHide();
    const root = ensureShadowHost();
    root.innerHTML = `
      <style>${getStyles()}</style>
      <div class="cl-card warn">
        <div class="hdr">
          <div class="brand">
            <span>🔗 Zen CleanLink</span>
            <span class="badge orange">Resolving...</span>
          </div>
          <button class="close-btn" id="cl-close">✕</button>
        </div>
        <div class="lbl">Target Link</div>
        <div class="url-box clean">${escapeHtml(originalUrl)}</div>
        <div style="color:#a9b1d6;font-size:10.5px;">Resolving redirect chain and stripping tracking parameters...</div>
      </div>
    `;
    const closeBtn = root.getElementById("cl-close");
    if (closeBtn) closeBtn.addEventListener("click", removeToast);
  }

  function renderResult(res, copied = false) {
    clearAutoHide();
    const root = ensureShadowHost();
    const removed = res.removedParams || [];
    const changed = res.originalUrl !== res.cleanUrl;

    let badgeText = copied
      ? "Copied ✓"
      : changed
      ? `${removed.length} Tracker${removed.length === 1 ? "" : "s"} Removed`
      : "Clean URL ✓";

    if (res.unwrapped && !copied) {
      badgeText = `Unshortened${removed.length ? ` • -${removed.length}` : ""}`;
    }

    const chipsHtml = [];
    if (res.unwrapped) {
      chipsHtml.push(`<span class="chip unwrap">↪ Redirect Unwrapped</span>`);
    }
    removed.forEach((p) => {
      chipsHtml.push(`<span class="chip">-${escapeHtml(p)}</span>`);
    });

    root.innerHTML = `
      <style>${getStyles()}</style>
      <div class="cl-card">
        <div class="hdr">
          <div class="brand">
            <span>🔗 Zen CleanLink</span>
            <span class="badge">${escapeHtml(badgeText)}</span>
          </div>
          <button class="close-btn" id="cl-close">✕</button>
        </div>
        ${
          changed
            ? `<div class="lbl">Original / Short URL</div>
               <div class="url-box orig">${escapeHtml(res.originalUrl)}</div>`
            : ""
        }
        <div class="lbl">Final Clean URL</div>
        <div class="url-box clean">${escapeHtml(res.cleanUrl)}</div>
        ${
          chipsHtml.length > 0
            ? `<div class="lbl">Stripped Parameters</div>
               <div class="chips">${chipsHtml.join("")}</div>`
            : ""
        }
        <div class="actions">
          <button class="btn primary" id="cl-copy">${
            copied ? "✓ Copied" : "📋 Copy"
          }</button>
          <button class="btn" id="cl-vt">🛡️ Open in VirusTotal</button>
          <button class="btn" id="cl-open">↗ Open Clean Link</button>
        </div>
      </div>
    `;

    const closeBtn = root.getElementById("cl-close");
    if (closeBtn) closeBtn.addEventListener("click", removeToast);

    const copyBtn = root.getElementById("cl-copy");
    if (copyBtn) {
      copyBtn.addEventListener("click", async () => {
        await copyTextFallback(res.cleanUrl);
        copyBtn.textContent = "✓ Copied";
      });
    }

    const vtBtn = root.getElementById("cl-vt");
    if (vtBtn) {
      vtBtn.addEventListener("click", () => {
        sendRuntimeMessage({
          type: "CLEANLINK_OPEN_TAB",
          url: `https://www.virustotal.com/gui/search/${encodeURIComponent(
            res.cleanUrl
          )}`
        });
      });
    }

    const openBtn = root.getElementById("cl-open");
    if (openBtn) {
      openBtn.addEventListener("click", () => {
        sendRuntimeMessage({
          type: "CLEANLINK_OPEN_TAB",
          url: res.cleanUrl
        });
      });
    }

    autoHideTimer = setTimeout(removeToast, 14000);
  }

  // Alt + Hover over any <a href> link to quickly preview/unshorten & clean the link
  document.addEventListener(
    "mouseover",
    (e) => {
      if (!e.altKey) return;
      const anchor = e.target && e.target.closest ? e.target.closest("a[href]") : null;
      if (!anchor || !anchor.href) return;
      if (!/^https?:\/\//i.test(anchor.href)) return;
      if (anchor.href === lastHoverHref && hostEl) return;

      lastHoverHref = anchor.href;
      if (hoverDebounceTimer) clearTimeout(hoverDebounceTimer);
      hoverDebounceTimer = setTimeout(async () => {
        renderLoading(anchor.href);
        const resp = await sendRuntimeMessage({
          type: "CLEANLINK_RESOLVE_URL",
          url: anchor.href,
          unshorten: true,
          forceResolve: false,
          saveHistory: false
        });
        if (resp && resp.ok && resp.result) {
          renderResult(resp.result, false);
        } else {
          removeToast();
        }
      }, 150);
    },
    true
  );

  ext.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return false;

    if (message.type === "CLEANLINK_COPY_TEXT") {
      copyTextFallback(message.text).then((ok) => sendResponse({ ok }));
      return true;
    }

    if (message.type === "CLEANLINK_TOAST_LOADING") {
      renderLoading(message.originalUrl);
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === "CLEANLINK_TOAST_RESULT" && message.result) {
      renderResult(message.result, Boolean(message.copied));
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });
})();
