(() => {
  const hasBrowser = typeof browser !== "undefined" && browser && browser.runtime;
  const ext = hasBrowser ? browser : chrome;

  let hostEl = null;
  let shadowRoot = null;
  let autoHideTimer = null;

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
    const staleHost = document.getElementById("zen-vt-toast-host");
    if (staleHost && staleHost.parentNode) {
      staleHost.parentNode.removeChild(staleHost);
    }
    hostEl = document.createElement("div");
    hostEl.id = "zen-vt-toast-host";
    (document.body || document.documentElement).appendChild(hostEl);
    shadowRoot = hostEl.attachShadow({ mode: "closed" });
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

  function getStyles() {
    return `
      * {
        box-sizing: border-box;
        margin: 0;
        padding: 0;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      .vt-card {
        pointer-events: auto;
        width: 330px;
        background: #16161e;
        color: #c0caf5;
        border: 1px solid #3b4261;
        border-radius: 8px;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.65);
        padding: 11px 12px;
        font-size: 12px;
        line-height: 1.4;
        animation: vtSlideIn 0.16s ease-out;
      }
      @keyframes vtSlideIn {
        from { opacity: 0; transform: translateY(-8px); }
        to { opacity: 1; transform: translateY(0); }
      }
      .vt-card.verdict-clean { border-left: 4px solid #9ece6a; }
      .vt-card.verdict-malicious { border-left: 4px solid #f7768e; }
      .vt-card.verdict-suspicious { border-left: 4px solid #e0af68; }
      .vt-card.verdict-unknown { border-left: 4px solid #565f89; }
      .vt-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 6px;
      }
      .vt-brand {
        display: flex;
        align-items: center;
        gap: 6px;
        font-weight: 600;
        font-size: 12px;
        color: #c0caf5;
      }
      .vt-badge {
        display: inline-flex;
        align-items: center;
        padding: 1px 6px;
        border-radius: 4px;
        font-size: 10.5px;
        font-weight: 700;
      }
      .vt-badge.clean { background: rgba(158, 206, 106, 0.18); color: #9ece6a; border: 1px solid rgba(158, 206, 106, 0.35); }
      .vt-badge.malicious { background: rgba(247, 118, 142, 0.2); color: #f7768e; border: 1px solid rgba(247, 118, 142, 0.4); }
      .vt-badge.suspicious { background: rgba(224, 175, 104, 0.2); color: #e0af68; border: 1px solid rgba(224, 175, 104, 0.4); }
      .vt-badge.unknown { background: #24283b; color: #a9b1d6; border: 1px solid #3b4261; }
      .vt-close {
        background: transparent;
        border: none;
        color: #565f89;
        cursor: pointer;
        font-size: 13px;
        padding: 2px 5px;
        border-radius: 4px;
      }
      .vt-close:hover {
        background: #24283b;
        color: #c0caf5;
      }
      .vt-target {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 11px;
        color: #a9b1d6;
        background: #1a1b26;
        border: 1px solid #2f3549;
        border-radius: 4px;
        padding: 4px 6px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        margin-bottom: 8px;
      }
      .vt-stats-row {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 11px;
        color: #c0caf5;
        margin-bottom: 7px;
      }
      .vt-detections {
        background: #1a1b26;
        border: 1px solid #3b4261;
        border-radius: 4px;
        padding: 5px 7px;
        margin-bottom: 8px;
        max-height: 88px;
        overflow-y: auto;
      }
      .vt-det-row {
        display: flex;
        justify-content: space-between;
        font-size: 10.5px;
        padding: 1.5px 0;
        border-bottom: 1px solid #2f3549;
      }
      .vt-det-row:last-child { border-bottom: none; }
      .vt-det-engine { color: #c0caf5; font-weight: 500; }
      .vt-det-res { color: #f7768e; font-family: ui-monospace, monospace; }
      .vt-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 6px;
      }
      .vt-btn {
        background: #24283b;
        color: #c0caf5;
        border: 1px solid #3b4261;
        border-radius: 4px;
        padding: 4px 8px;
        font-size: 11px;
        font-weight: 500;
        cursor: pointer;
        text-decoration: none;
      }
      .vt-btn:hover {
        background: #283457;
        color: #c0caf5;
      }
      .vt-btn.primary {
        background: #7aa2f7;
        border-color: #7aa2f7;
        color: #16161e;
        font-weight: 600;
      }
      .vt-btn.primary:hover {
        background: #89b4fa;
      }
      .vt-error {
        color: #f7768e;
        font-size: 11px;
        margin-bottom: 8px;
      }
    `;
  }

  function renderLoading(label, query) {
    clearAutoHide();
    const root = ensureShadowHost();
    root.innerHTML = `
      <style>${getStyles()}</style>
      <div class="vt-card verdict-unknown">
        <div class="vt-header">
          <div class="vt-brand">
            <span>🛡️ VirusTotal</span>
            <span class="vt-badge unknown">Scanning...</span>
          </div>
          <button class="vt-close" id="vt-close-btn" title="Close">✕</button>
        </div>
        <div class="vt-target" title="${escapeHtml(query)}">${escapeHtml(query)}</div>
        <div class="vt-stats-row">${escapeHtml(label || "Querying VirusTotal API v3...")}</div>
      </div>
    `;
    const closeBtn = root.getElementById("vt-close-btn");
    if (closeBtn) closeBtn.addEventListener("click", removeToast);
  }

  function renderResult(result) {
    clearAutoHide();
    const root = ensureShadowHost();

    const s = result.stats || { malicious: 0, suspicious: 0, harmless: 0, undetected: 0, total: 0 };
    const isPending = !result.notFound && (s.total === 0 || result.verdict === "unknown" || result.verdict === "pending");
    let badgeClass = "clean";
    let badgeText = `Clean (0/${s.total})`;
    let summaryText = `${s.harmless + s.undetected} security vendors reported clean.`;

    if (result.notFound) {
      badgeClass = "unknown";
      badgeText = "Not Found";
      summaryText = "This hash is not yet in the VirusTotal database.";
    } else if (isPending) {
      badgeClass = "unknown";
      badgeText = "Analyzing (0/0)";
      summaryText = "VirusTotal is still scanning this target. Check again in a few seconds.";
    } else if (s.malicious > 0) {
      badgeClass = "malicious";
      badgeText = `Malicious (${s.malicious}/${s.total})`;
      summaryText = `⚠️ ${s.malicious} malicious, ${s.suspicious} suspicious detection(s)!`;
    } else if (s.suspicious > 0) {
      badgeClass = "suspicious";
      badgeText = `Suspicious (${s.suspicious}/${s.total})`;
      summaryText = `${s.suspicious} security vendor(s) flagged as suspicious.`;
    }

    let detHtml = "";
    if (Array.isArray(result.detections) && result.detections.length > 0) {
      const rows = result.detections
        .slice(0, 6)
        .map(
          (d) => `
          <div class="vt-det-row">
            <span class="vt-det-engine">${escapeHtml(d.engine)}</span>
            <span class="vt-det-res">${escapeHtml(d.result)}</span>
          </div>`
        )
        .join("");
      detHtml = `<div class="vt-detections">${rows}</div>`;
    }

    root.innerHTML = `
      <style>${getStyles()}</style>
      <div class="vt-card verdict-${badgeClass}">
        <div class="vt-header">
          <div class="vt-brand">
            <span>🛡️ VirusTotal</span>
            <span class="vt-badge ${badgeClass}">${escapeHtml(badgeText)}</span>
          </div>
          <button class="vt-close" id="vt-close-btn" title="Close">✕</button>
        </div>
        <div class="vt-target" title="${escapeHtml(result.query)}">${escapeHtml(result.displayTitle || result.query)}</div>
        <div class="vt-stats-row">${escapeHtml(summaryText)}</div>
        ${detHtml}
        <div class="vt-actions">
          <button class="vt-btn" id="vt-rescan-btn">${isPending ? "🔄 Check Result" : "🔄 Rescan"}</button>
          <button class="vt-btn primary" id="vt-open-gui-btn">↗ VT Report</button>
        </div>
      </div>
    `;

    const closeBtn = root.getElementById("vt-close-btn");
    if (closeBtn) closeBtn.addEventListener("click", removeToast);

    const openBtn = root.getElementById("vt-open-gui-btn");
    if (openBtn && result.vtGuiUrl) {
      openBtn.addEventListener("click", () => {
        sendRuntimeMessage({ type: "VT_OPEN_TAB", url: result.vtGuiUrl });
      });
    }

    const rescanBtn = root.getElementById("vt-rescan-btn");
    if (rescanBtn) {
      rescanBtn.addEventListener("click", async () => {
        renderLoading(isPending ? "Checking analysis result..." : "Re-analyzing...", result.query);
        const res = await sendRuntimeMessage({
          type: "VT_SCAN_REQUEST",
          query: result.query,
          forceType: result.targetType,
          forceRefresh: !isPending
        });
        if (res && res.ok && res.result) {
          renderResult(res.result);
        } else {
          renderError(
            result.query,
            (res && res.error) || "Rescan failed.",
            res && res.vtGuiUrl
          );
        }
      });
    }

    // Auto-close after 12 seconds if clean, keep longer if malicious
    const duration = s.malicious > 0 || s.suspicious > 0 ? 25000 : 12000;
    autoHideTimer = setTimeout(removeToast, duration);
  }

  function renderError(query, errorMsg, vtGuiUrl) {
    clearAutoHide();
    const root = ensureShadowHost();
    root.innerHTML = `
      <style>${getStyles()}</style>
      <div class="vt-card verdict-malicious">
        <div class="vt-header">
          <div class="vt-brand">
            <span>🛡️ VirusTotal</span>
            <span class="vt-badge unknown">Warning</span>
          </div>
          <button class="vt-close" id="vt-close-btn" title="Close">✕</button>
        </div>
        <div class="vt-target" title="${escapeHtml(query)}">${escapeHtml(query)}</div>
        <div class="vt-error">${escapeHtml(errorMsg)}</div>
        <div class="vt-actions">
          ${
            vtGuiUrl
              ? `<button class="vt-btn primary" id="vt-open-gui-btn">↗ Open in VT Web</button>`
              : ""
          }
        </div>
      </div>
    `;

    const closeBtn = root.getElementById("vt-close-btn");
    if (closeBtn) closeBtn.addEventListener("click", removeToast);

    const openBtn = root.getElementById("vt-open-gui-btn");
    if (openBtn && vtGuiUrl) {
      openBtn.addEventListener("click", () => {
        sendRuntimeMessage({ type: "VT_OPEN_TAB", url: vtGuiUrl });
        removeToast();
      });
    }

    autoHideTimer = setTimeout(removeToast, 14000);
  }

  ext.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || !message.type) return false;

    if (message.type === "VT_OVERLAY_LOADING") {
      renderLoading(message.label, message.query);
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === "VT_OVERLAY_RESULT" && message.result) {
      renderResult(message.result);
      sendResponse({ ok: true });
      return false;
    }

    if (message.type === "VT_OVERLAY_ERROR") {
      renderError(message.query, message.error, message.vtGuiUrl);
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });
})();
