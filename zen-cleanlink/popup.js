(() => {
  const hasBrowser = typeof browser !== "undefined" && browser && browser.runtime;
  const ext = hasBrowser ? browser : chrome;

  const totalPill = document.getElementById("total-pill");
  const toggleEnabledBtn = document.getElementById("toggle-enabled-btn");
  const copyTabBtn = document.getElementById("copy-tab-btn");
  const whitelistBtn = document.getElementById("whitelist-btn");
  const urlInput = document.getElementById("url-input");
  const resolveBtn = document.getElementById("resolve-btn");

  const inspectCard = document.getElementById("inspect-card");
  const inspectBadge = document.getElementById("inspect-badge");
  const inspectOrig = document.getElementById("inspect-orig");
  const inspectHopsWrap = document.getElementById("inspect-hops-wrap");
  const inspectHops = document.getElementById("inspect-hops");
  const inspectClean = document.getElementById("inspect-clean");
  const inspectParamsWrap = document.getElementById("inspect-params-wrap");
  const inspectParams = document.getElementById("inspect-params");
  const inspectCopyBtn = document.getElementById("inspect-copy-btn");
  const inspectVtBtn = document.getElementById("inspect-vt-btn");
  const inspectOpenBtn = document.getElementById("inspect-open-btn");

  const clearHistoryBtn = document.getElementById("clear-history-btn");
  const historyList = document.getElementById("history-list");

  let activeTab = null;
  let currentDomain = "";
  let currentInspectedResult = null;

  function sendMessage(msg) {
    if (hasBrowser) {
      try {
        return browser.runtime.sendMessage(msg).catch(() => null);
      } catch (_) {
        return Promise.resolve(null);
      }
    }
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          if (chrome.runtime.lastError) resolve(null);
          else resolve(res);
        });
      } catch (_) {
        resolve(null);
      }
    });
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  async function copyToClipboard(text) {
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
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (_) {}
    ta.remove();
    return ok;
  }

  function normalizeHost(hostname) {
    return String(hostname || "")
      .toLowerCase()
      .replace(/^www\./, "");
  }

  function updateHeaderState(state) {
    if (!state) return;
    totalPill.textContent = `${state.totalStripped || 0} trackers`;
    const enabled = state.enabled !== false;
    toggleEnabledBtn.textContent = enabled
      ? "Auto: On"
      : "Auto: Off";
    toggleEnabledBtn.classList.toggle("active", enabled);

    if (currentDomain) {
      const isWl = (state.whitelist || []).some(
        (w) => currentDomain === w || currentDomain.endsWith(`.${w}`)
      );
      whitelistBtn.textContent = isWl
        ? `✓ ${currentDomain} Exempt`
        : "🛡️ Disable on this site";
      whitelistBtn.classList.toggle("warn-active", isWl);
    } else {
      whitelistBtn.disabled = true;
    }
  }

  function renderInspectResult(res) {
    currentInspectedResult = res;
    inspectCard.classList.remove("hidden");
    inspectOrig.textContent = res.originalUrl;
    inspectClean.textContent = res.cleanUrl;

    const removed = res.removedParams || [];
    if (res.unwrapped) {
      inspectBadge.textContent = `Unshortened • -${removed.length} tracker${removed.length === 1 ? "" : "s"}`;
    } else if (removed.length > 0) {
      inspectBadge.textContent = `${removed.length} tracker${removed.length === 1 ? "" : "s"} stripped`;
    } else {
      inspectBadge.textContent = "Clean URL ✓";
    }

    const hops = res.hops || [];
    if (hops.length > 0) {
      inspectHopsWrap.classList.remove("hidden");
      inspectHops.innerHTML = hops
        .map(
          (h, idx) =>
            `<div class="hop-item">#${idx + 1} (${escapeHtml(
              h.type
            )}): ${escapeHtml(h.to)}</div>`
        )
        .join("");
    } else {
      inspectHopsWrap.classList.add("hidden");
      inspectHops.innerHTML = "";
    }

    if (removed.length > 0) {
      inspectParamsWrap.classList.remove("hidden");
      inspectParams.innerHTML = removed
        .map((p) => `<span class="chip">-${escapeHtml(p)}</span>`)
        .join("");
    } else {
      inspectParamsWrap.classList.add("hidden");
      inspectParams.innerHTML = "";
    }
  }

  function renderHistory(items) {
    if (!Array.isArray(items) || items.length === 0) {
      historyList.innerHTML = `<div class="empty-msg">No cleaned or resolved links yet.</div>`;
      return;
    }
    historyList.innerHTML = items
      .slice(0, 20)
      .map((item, idx) => {
        const removed = item.removedParams || [];
        const tags = [];
        if (item.unwrapped) {
          tags.push(`<span class="chip">↪ Unshortened</span>`);
        }
        removed.slice(0, 4).forEach((p) => {
          tags.push(`<span class="chip">-${escapeHtml(p)}</span>`);
        });
        return `
          <div class="hist-item" data-idx="${idx}">
            <div class="hist-top">
              <div class="hist-clean" title="${escapeHtml(item.cleanUrl)}">${escapeHtml(
          item.cleanUrl
        )}</div>
              <div class="hist-btns">
                <button class="btn small hist-copy" data-url="${escapeHtml(
                  item.cleanUrl
                )}">📋</button>
                <button class="btn small hist-vt" data-url="${escapeHtml(
                  item.cleanUrl
                )}" title="VirusTotal">🛡️</button>
                <button class="btn small hist-open" data-url="${escapeHtml(
                  item.cleanUrl
                )}">↗</button>
              </div>
            </div>
            <div class="hist-orig" title="${escapeHtml(item.originalUrl)}">${escapeHtml(
          item.originalUrl
        )}</div>
            ${
              tags.length > 0
                ? `<div class="hist-meta"><div class="hist-tags">${tags.join(
                    ""
                  )}</div></div>`
                : ""
            }
          </div>
        `;
      })
      .join("");

    historyList.querySelectorAll(".hist-copy").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const u = btn.getAttribute("data-url");
        await copyToClipboard(u);
        btn.textContent = "✓";
        setTimeout(() => {
          btn.textContent = "📋";
        }, 1200);
      });
    });

    historyList.querySelectorAll(".hist-vt").forEach((btn) => {
      btn.addEventListener("click", () => {
        const u = btn.getAttribute("data-url");
        sendMessage({
          type: "CLEANLINK_OPEN_TAB",
          url: `https://www.virustotal.com/gui/search/${encodeURIComponent(u)}`
        }).catch(() => null);
      });
    });

    historyList.querySelectorAll(".hist-open").forEach((btn) => {
      btn.addEventListener("click", () => {
        const u = btn.getAttribute("data-url");
        sendMessage({
          type: "CLEANLINK_OPEN_TAB",
          url: u
        }).catch(() => null);
      });
    });
  }

  async function refreshState() {
    const res = await sendMessage({
      type: "CLEANLINK_GET_STATE",
      tabId: activeTab ? activeTab.id : -1
    });
    if (res && res.ok) {
      updateHeaderState(res.state);
      renderHistory(res.history);
    }
  }

  toggleEnabledBtn.addEventListener("click", async () => {
    const isNowActive = !toggleEnabledBtn.classList.contains("active");
    const res = await sendMessage({
      type: "CLEANLINK_SET_ENABLED",
      enabled: isNowActive
    });
    if (res && res.ok) {
      updateHeaderState(res.state);
    }
  });

  whitelistBtn.addEventListener("click", async () => {
    if (!currentDomain) return;
    const res = await sendMessage({
      type: "CLEANLINK_TOGGLE_WHITELIST",
      domain: currentDomain
    });
    if (res && res.ok) {
      updateHeaderState(res.state);
    }
  });

  copyTabBtn.addEventListener("click", async () => {
    if (!activeTab || !activeTab.url) return;
    copyTabBtn.disabled = true;
    try {
      const res = await sendMessage({
        type: "CLEANLINK_RESOLVE_URL",
        url: activeTab.url,
        unshorten: false,
        saveHistory: true
      });
      if (res && res.ok && res.result) {
        await copyToClipboard(res.result.cleanUrl);
        copyTabBtn.textContent = "✓ Clean URL Copied";
        renderInspectResult(res.result);
        await refreshState();
        setTimeout(() => {
          copyTabBtn.textContent = "📋 Copy Clean Tab URL";
        }, 1500);
      }
    } finally {
      copyTabBtn.disabled = false;
    }
  });

  async function handleResolveInput() {
    const raw = urlInput.value.trim();
    if (!raw) return;
    resolveBtn.disabled = true;
    resolveBtn.textContent = "Resolving...";
    try {
      const res = await sendMessage({
        type: "CLEANLINK_RESOLVE_URL",
        url: raw,
        unshorten: true,
        forceResolve: true,
        saveHistory: true
      });
      if (res && res.ok && res.result) {
        renderInspectResult(res.result);
        await refreshState();
      }
    } finally {
      resolveBtn.disabled = false;
      resolveBtn.textContent = "Resolve & Clean";
    }
  }

  resolveBtn.addEventListener("click", handleResolveInput);
  urlInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") handleResolveInput();
  });

  inspectCopyBtn.addEventListener("click", async () => {
    if (!currentInspectedResult) return;
    await copyToClipboard(currentInspectedResult.cleanUrl);
    inspectCopyBtn.textContent = "✓ Copied";
    setTimeout(() => {
      inspectCopyBtn.textContent = "📋 Copy Clean Link";
    }, 1200);
  });

  inspectVtBtn.addEventListener("click", () => {
    if (!currentInspectedResult) return;
    sendMessage({
      type: "CLEANLINK_OPEN_TAB",
      url: `https://www.virustotal.com/gui/search/${encodeURIComponent(
        currentInspectedResult.cleanUrl
      )}`
    }).catch(() => null);
  });

  inspectOpenBtn.addEventListener("click", () => {
    if (!currentInspectedResult) return;
    sendMessage({
      type: "CLEANLINK_OPEN_TAB",
      url: currentInspectedResult.cleanUrl
    }).catch(() => null);
  });

  clearHistoryBtn.addEventListener("click", async () => {
    await sendMessage({ type: "CLEANLINK_CLEAR_HISTORY" });
    renderHistory([]);
  });

  // Init
  (async () => {
    try {
      const tabs = hasBrowser
        ? await browser.tabs.query({ active: true, currentWindow: true }).catch(() => [])
        : await new Promise((resolve) =>
            chrome.tabs.query({ active: true, currentWindow: true }, (t) =>
              resolve(chrome.runtime.lastError ? [] : t || [])
            )
          );
      activeTab = tabs && tabs[0] ? tabs[0] : null;
      if (activeTab && activeTab.url && /^https?:\/\//i.test(activeTab.url)) {
        try {
          const u = new URL(activeTab.url);
          currentDomain = normalizeHost(u.hostname);
        } catch (_) {}
      }
      await refreshState();
    } catch (_) {}
  })();
})();
