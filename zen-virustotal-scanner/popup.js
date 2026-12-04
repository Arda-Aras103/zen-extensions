const hasBrowser = typeof browser !== "undefined" && browser && browser.runtime;
const ext = hasBrowser ? browser : chrome;

const STORAGE_KEYS = {
  API_KEY: "vt_api_key",
  HISTORY: "vt_scan_history"
};

const apiStatusBadge = document.getElementById("api-status-badge");
const toggleApiBtn = document.getElementById("toggle-api-btn");
const clearHistoryBtn = document.getElementById("clear-history-btn");
const apiPanel = document.getElementById("api-panel");
const getApiLink = document.getElementById("get-api-link");
const apiKeyInput = document.getElementById("api-key-input");
const saveApiBtn = document.getElementById("save-api-btn");

const scanTabBtn = document.getElementById("scan-tab-btn");
const scanDomainBtn = document.getElementById("scan-domain-btn");
const openVtWebBtn = document.getElementById("open-vt-web-btn");

const queryForm = document.getElementById("query-form");
const queryInput = document.getElementById("query-input");
const querySubmitBtn = document.getElementById("query-submit-btn");

const fileDropzone = document.getElementById("file-dropzone");
const fileDropLabel = document.getElementById("file-drop-label");
const fileInput = document.getElementById("file-input");

const activeResultEl = document.getElementById("active-result");
const historyCountEl = document.getElementById("history-count");
const historyListEl = document.getElementById("history-list");

const MAX_LOCAL_FILE_BYTES = 150 * 1024 * 1024;
const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

let currentApiKey = "";
let historyItems = [];
let pendingLocalFile = null; // Stores last selected File object if user wants to upload to VT

function storageGet(keys) {
  if (hasBrowser) return browser.storage.local.get(keys);
  return new Promise((resolve) => chrome.storage.local.get(keys, (res) => resolve(res || {})));
}

function storageSet(obj) {
  if (hasBrowser) return browser.storage.local.set(obj);
  return new Promise((resolve) => chrome.storage.local.set(obj, () => resolve()));
}

function tabsQuery(queryInfo) {
  if (hasBrowser) return browser.tabs.query(queryInfo);
  return new Promise((resolve) => chrome.tabs.query(queryInfo, (tabs) => resolve(tabs || [])));
}

function tabsCreate(createProperties) {
  if (hasBrowser) return browser.tabs.create(createProperties).catch(() => null);
  return new Promise((resolve) => chrome.tabs.create(createProperties, (tab) => resolve(tab || null)));
}

async function sendRuntimeMessage(msg) {
  if (hasBrowser) {
    try {
      return await browser.runtime.sendMessage(msg);
    } catch (err) {
      return { ok: false, error: (err && err.message) || "Failed to send message." };
    }
  }
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(msg, (res) => {
        if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
        else resolve(res);
      });
    } catch (err) {
      resolve({ ok: false, error: (err && err.message) || "Failed to send message." });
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

function isIpAddress(host) {
  const clean = String(host || "").replace(/^\[|\]$/g, "");
  return IPV4_RE.test(clean) || clean.includes(":");
}

function setScanControlsDisabled(disabled) {
  scanTabBtn.disabled = disabled;
  scanDomainBtn.disabled = disabled;
  openVtWebBtn.disabled = disabled;
  querySubmitBtn.disabled = disabled;
}

function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function formatRelativeDate(unixSeconds) {
  if (!unixSeconds) return null;
  const diffMs = Date.now() - unixSeconds * 1000;
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const date = new Date(unixSeconds * 1000);
  return date.toLocaleDateString("en-US");
}

function updateApiStatusUi() {
  if (currentApiKey && currentApiKey.length >= 32) {
    apiStatusBadge.textContent = "API Ready";
    apiStatusBadge.className = "status-badge ok";
  } else {
    apiStatusBadge.textContent = "No API";
    apiStatusBadge.className = "status-badge warn";
  }
}

async function getActiveHttpTab() {
  const tabs = await tabsQuery({ active: true, currentWindow: true });
  const tab = tabs && tabs[0];
  if (!tab || !tab.url || !/^https?:\/\//i.test(tab.url)) {
    return null;
  }
  return tab;
}

function renderLoadingState(title, subtitle) {
  activeResultEl.className = "result-box verdict-unknown";
  activeResultEl.innerHTML = `
    <div class="res-header">
      <span class="res-badge unknown">⏳ Scanning...</span>
      <span class="res-type-tag">VT API v3</span>
    </div>
    <div class="res-target-row">
      <div class="res-target" title="${escapeHtml(title)}">${escapeHtml(title)}</div>
    </div>
    <div class="res-meta">
      <span class="meta-chip">${escapeHtml(subtitle || "Querying VirusTotal, please wait...")}</span>
    </div>
  `;
}

function renderErrorState(query, errorMsg, vtGuiUrl = null) {
  activeResultEl.className = "result-box verdict-malicious";
  activeResultEl.innerHTML = `
    <div class="res-header">
      <span class="res-badge malicious">⚠️ Error / Warning</span>
    </div>
    ${
      query
        ? `<div class="res-target-row"><div class="res-target" title="${escapeHtml(query)}">${escapeHtml(query)}</div></div>`
        : ""
    }
    <div style="color:#f7768e;font-size:10.5px;margin-bottom:7px;line-height:1.35;">
      ${escapeHtml(errorMsg)}
    </div>
    <div class="res-actions">
      <button id="err-open-api-btn" class="btn">🔑 API Settings</button>
      ${
        vtGuiUrl
          ? `<button id="err-open-web-btn" class="btn primary">↗ Open in VT Web</button>`
          : ""
      }
    </div>
  `;

  const openApiBtn = document.getElementById("err-open-api-btn");
  if (openApiBtn) {
    openApiBtn.addEventListener("click", () => {
      apiPanel.classList.remove("hidden");
      toggleApiBtn.classList.add("active");
      apiKeyInput.focus();
    });
  }

  const openWebBtn = document.getElementById("err-open-web-btn");
  if (openWebBtn && vtGuiUrl) {
    openWebBtn.addEventListener("click", () => {
      tabsCreate({ url: vtGuiUrl });
    });
  }
}

function renderResultCard(result) {
  if (!result) return;
  const s = result.stats || { malicious: 0, suspicious: 0, harmless: 0, undetected: 0, total: 0 };
  const total = Math.max(s.total, 1);

  const isPending = !result.notFound && (s.total === 0 || result.verdict === "unknown" || result.verdict === "pending");

  let badgeClass = "clean";
  let badgeText = `🟢 Clean (0/${s.total})`;

  if (result.notFound) {
    badgeClass = "unknown";
    badgeText = "⚪ Not Found on VT";
  } else if (isPending) {
    badgeClass = "unknown";
    badgeText = "⏳ Analyzing (0/0)";
  } else if (s.malicious > 0) {
    badgeClass = "malicious";
    badgeText = `🔴 Malicious (${s.malicious}/${s.total})`;
  } else if (s.suspicious > 0) {
    badgeClass = "suspicious";
    badgeText = `🟠 Suspicious (${s.suspicious}/${s.total})`;
  }

  const malPct = ((s.malicious / total) * 100).toFixed(1);
  const suspPct = ((s.suspicious / total) * 100).toFixed(1);
  const cleanPct = ((s.harmless / total) * 100).toFixed(1);
  const undetPct = ((s.undetected / total) * 100).toFixed(1);

  const chips = [];
  if (!result.notFound && !isPending) {
    chips.push(`Clean: ${s.harmless}`);
    chips.push(`Undetected: ${s.undetected}`);
    if (s.suspicious > 0) chips.push(`Suspicious: ${s.suspicious}`);
  }
  if (typeof result.reputation === "number") {
    chips.push(`Reputation: ${result.reputation > 0 ? "+" + result.reputation : result.reputation}`);
  }
  const relDate = formatRelativeDate(result.lastAnalysisDate);
  if (relDate) chips.push(`Analyzed: ${relDate}`);

  const meta = result.meta || {};
  if (meta.typeDescription) chips.push(meta.typeDescription);
  const sizeStr = formatBytes(meta.size);
  if (sizeStr) chips.push(sizeStr);
  if (meta.httpCode) chips.push(`HTTP ${meta.httpCode}`);
  if (meta.registrar) chips.push(meta.registrar);
  if (meta.country) chips.push(`Country: ${meta.country}`);
  if (meta.asOwner) chips.push(meta.asOwner);

  const chipsHtml = chips.map((c) => `<span class="meta-chip">${escapeHtml(c)}</span>`).join("");

  let detectionsHtml = "";
  if (Array.isArray(result.detections) && result.detections.length > 0) {
    const rows = result.detections
      .map(
        (d) => `
        <div class="det-item">
          <span class="det-engine">${escapeHtml(d.engine)}</span>
          <span class="det-val" title="${escapeHtml(d.result)}">${escapeHtml(d.result)}</span>
        </div>`
      )
      .join("");
    detectionsHtml = `<div class="detections-box">${rows}</div>`;
  } else if (result.notFound) {
    detectionsHtml = `
      <div style="color:#a9b1d6;font-size:10.5px;margin-bottom:6px;line-height:1.35;">
        This file hash (<code>${escapeHtml(result.query.slice(0, 16))}...</code>) is not yet in VirusTotal's database.
      </div>
    `;
  } else if (isPending) {
    detectionsHtml = `
      <div style="color:#a9b1d6;font-size:10.5px;margin-bottom:6px;line-height:1.35;">
        VirusTotal is still analyzing this target. Click <b>Check Result</b> in a few seconds.
      </div>
    `;
  }

  const canUploadLocalFile =
    result.notFound &&
    result.targetType === "hash" &&
    pendingLocalFile &&
    pendingLocalFile.sha256 === result.query;

  activeResultEl.className = `result-box verdict-${badgeClass}`;
  activeResultEl.innerHTML = `
    <div class="res-header">
      <span class="res-badge ${badgeClass}">${escapeHtml(badgeText)}</span>
      <span class="res-type-tag">${escapeHtml(result.hashType || result.targetType)}</span>
    </div>
    <div class="res-target-row">
      <div class="res-target" title="${escapeHtml(result.query)}">${escapeHtml(
    result.displayTitle || result.query
  )}</div>
      <button id="copy-query-btn" class="copy-btn" title="Copy query / SHA-256 hash">Copy</button>
    </div>
    ${
      !result.notFound && !isPending
        ? `
      <div class="progress-bar" title="Malicious: ${s.malicious} | Suspicious: ${s.suspicious} | Clean: ${s.harmless} | Undetected: ${s.undetected}">
        <div class="bar-seg mal" style="width:${malPct}%"></div>
        <div class="bar-seg susp" style="width:${suspPct}%"></div>
        <div class="bar-seg clean" style="width:${cleanPct}%"></div>
        <div class="bar-seg undet" style="width:${undetPct}%"></div>
      </div>`
        : ""
    }
    <div class="res-meta">${chipsHtml}</div>
    ${detectionsHtml}
    <div class="res-actions">
      ${
        canUploadLocalFile
          ? `<button id="upload-vt-file-btn" class="btn primary">☁️ Upload &amp; Scan File</button>`
          : isPending
          ? `<button id="rescan-active-btn" class="btn">🔄 Check Result</button>`
          : `<button id="rescan-active-btn" class="btn">🔄 Rescan</button>`
      }
      <button id="open-active-gui-btn" class="btn ${canUploadLocalFile ? "" : "primary"}">↗ VT Report</button>
    </div>
  `;

  const copyBtn = document.getElementById("copy-query-btn");
  if (copyBtn) {
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(result.query);
        copyBtn.textContent = "✓";
        setTimeout(() => {
          copyBtn.textContent = "Copy";
        }, 1200);
      } catch {}
    });
  }

  const openGuiBtn = document.getElementById("open-active-gui-btn");
  if (openGuiBtn && result.vtGuiUrl) {
    openGuiBtn.addEventListener("click", () => {
      tabsCreate({ url: result.vtGuiUrl });
    });
  }

  const rescanBtn = document.getElementById("rescan-active-btn");
  if (rescanBtn) {
    rescanBtn.addEventListener("click", () => {
      triggerScan(result.query, {
        forceType: result.targetType,
        forceRefresh: !isPending,
        fileName: result.displayTitle !== result.query ? result.displayTitle : null
      });
    });
  }

  const uploadBtn = document.getElementById("upload-vt-file-btn");
  if (uploadBtn && canUploadLocalFile) {
    uploadBtn.addEventListener("click", () => {
      uploadLocalFileToVt(pendingLocalFile.file, pendingLocalFile.sha256);
    });
  }
}

function renderHistoryList() {
  historyCountEl.textContent = String(historyItems.length);
  if (!historyItems.length) {
    historyListEl.innerHTML = `<div class="empty-state">No scan history yet.</div>`;
    return;
  }

  historyListEl.innerHTML = historyItems
    .map((item, idx) => {
      const s = item.stats || { malicious: 0, suspicious: 0, total: 0 };
      let scoreClass = "clean";
      let scoreText = `0/${s.total}`;

      if (item.notFound) {
        scoreClass = "unknown";
        scoreText = "N/A";
      } else if (s.total === 0 || item.verdict === "unknown" || item.verdict === "pending") {
        scoreClass = "unknown";
        scoreText = "⏳";
      } else if (s.malicious > 0) {
        scoreClass = "malicious";
        scoreText = `${s.malicious}/${s.total}`;
      } else if (s.suspicious > 0) {
        scoreClass = "suspicious";
        scoreText = `${s.suspicious}/${s.total}`;
      }

      const typeShort =
        item.targetType === "domain"
          ? "DOM"
          : item.targetType === "hash"
          ? "HASH"
          : item.targetType.toUpperCase();

      return `
        <div class="hist-row" data-idx="${idx}">
          <div class="hist-left">
            <span class="hist-score ${scoreClass}">${escapeHtml(scoreText)}</span>
            <span class="hist-type">${escapeHtml(typeShort)}</span>
            <span class="hist-title" title="${escapeHtml(item.query)}">${escapeHtml(
        item.displayTitle || item.query
      )}</span>
          </div>
          <button class="hist-del" data-del-id="${escapeHtml(item.id)}" title="Remove from list">✕</button>
        </div>
      `;
    })
    .join("");
}

async function loadState() {
  const store = await storageGet([STORAGE_KEYS.API_KEY, STORAGE_KEYS.HISTORY]);
  currentApiKey = (store[STORAGE_KEYS.API_KEY] || "").trim();
  apiKeyInput.value = currentApiKey;
  updateApiStatusUi();

  if (!currentApiKey) {
    apiPanel.classList.remove("hidden");
    toggleApiBtn.classList.add("active");
  }

  historyItems = Array.isArray(store[STORAGE_KEYS.HISTORY]) ? store[STORAGE_KEYS.HISTORY] : [];
  renderHistoryList();

  if (historyItems.length > 0 && activeResultEl.classList.contains("hidden")) {
    renderResultCard(historyItems[0]);
  }
}

async function triggerScan(rawQuery, options = {}) {
  const q = (rawQuery || "").trim();
  if (!q) return;

  setScanControlsDisabled(true);
  renderLoadingState(
    options.fileName || q,
    options.forceRefresh ? "Re-analyzing..." : "Querying VirusTotal API v3..."
  );

  try {
    const activeTab = await getActiveHttpTab();
    const tabId = activeTab ? activeTab.id : null;

    const response = await sendRuntimeMessage({
      type: "VT_SCAN_REQUEST",
      query: q,
      forceType: options.forceType || null,
      forceRefresh: Boolean(options.forceRefresh),
      fileName: options.fileName || null,
      fileSize: options.fileSize || null,
      tabId
    });

    if (response && response.ok && response.result) {
      renderResultCard(response.result);
      const store = await storageGet([STORAGE_KEYS.HISTORY]);
      historyItems = Array.isArray(store[STORAGE_KEYS.HISTORY]) ? store[STORAGE_KEYS.HISTORY] : [];
      renderHistoryList();
    } else {
      renderErrorState(
        options.fileName || q,
        (response && response.error) || "Scan failed.",
        response && response.vtGuiUrl
      );
    }
  } catch (err) {
    renderErrorState(
      options.fileName || q,
      (err && err.message) || "An unexpected error occurred during the scan."
    );
  } finally {
    setScanControlsDisabled(false);
  }
}

async function computeFileSha256(file) {
  if (file.size > MAX_LOCAL_FILE_BYTES) {
    throw new Error("File size exceeds the 150 MB limit.");
  }
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function handleSelectedFile(file) {
  if (!file) return;
  if (file.size > MAX_LOCAL_FILE_BYTES) {
    fileDropLabel.textContent = "📁 Select / Drop File (Local SHA-256 Check)";
    fileInput.value = "";
    renderErrorState(
      file.name,
      `File size exceeds the 150 MB limit (${formatBytes(file.size) || file.size + " B"}). Read aborted to prevent memory exhaustion.`
    );
    return;
  }
  try {
    fileDropLabel.textContent = `⏳ Computing SHA-256: ${file.name}`;
    const sha256 = await computeFileSha256(file);
    pendingLocalFile = { file, sha256 };
    fileDropLabel.textContent = `📁 ${file.name} (${sha256.slice(0, 10)}...)`;
    queryInput.value = sha256;
    await triggerScan(sha256, {
      forceType: "hash",
      fileName: file.name,
      fileSize: file.size
    });
  } catch (err) {
    fileDropLabel.textContent = "📁 Select / Drop File (Local SHA-256 Check)";
    renderErrorState(file.name, `Could not read file: ${err.message}`);
  } finally {
    fileInput.value = "";
  }
}

async function uploadLocalFileToVt(file, sha256) {
  if (!currentApiKey) {
    renderErrorState(file.name, "Save your VirusTotal API key before uploading a file.");
    return;
  }

  try {
    renderLoadingState(file.name, "Uploading file to VirusTotal and starting analysis...");

    let uploadUrl = "https://www.virustotal.com/api/v3/files";
    // Files > 32MB require special upload_url endpoint
    if (file.size > 32 * 1024 * 1024) {
      const urlRes = await fetch("https://www.virustotal.com/api/v3/files/upload_url", {
        headers: { "x-apikey": currentApiKey, Accept: "application/json" }
      });
      let urlJson = null;
      try {
        urlJson = await urlRes.json();
      } catch {}
      if (!urlRes.ok || !urlJson || !urlJson.data) {
        throw new Error(
          (urlJson && urlJson.error && urlJson.error.message) ||
            `Failed to obtain large-file upload URL (${urlRes.status}).`
        );
      }
      const parsedUploadUrl = new URL(String(urlJson.data));
      if (parsedUploadUrl.protocol !== "https:") {
        throw new Error("Insecure upload URL (HTTPS required).");
      }
      uploadUrl = parsedUploadUrl.toString();
    }

    const formData = new FormData();
    formData.append("file", file, file.name);

    const uploadHost = new URL(uploadUrl).hostname.toLowerCase();
    const uploadHeaders = { Accept: "application/json" };
    if (uploadHost === "virustotal.com" || uploadHost.endsWith(".virustotal.com")) {
      uploadHeaders["x-apikey"] = currentApiKey;
    }

    const upRes = await fetch(uploadUrl, {
      method: "POST",
      headers: uploadHeaders,
      body: formData
    });

    let upJson = null;
    try {
      upJson = await upRes.json();
    } catch {}
    if (!upRes.ok) {
      throw new Error(
        (upJson && upJson.error && upJson.error.message) || `Upload error (${upRes.status})`
      );
    }

    renderLoadingState(file.name, "File uploaded! Waiting for initial analysis result...");
    await new Promise((r) => setTimeout(r, 3000));
    await triggerScan(sha256, {
      forceType: "hash",
      fileName: file.name,
      fileSize: file.size
    });
  } catch (err) {
    renderErrorState(
      file.name,
      err.message || "An error occurred while uploading the file.",
      `https://www.virustotal.com/gui/file/${sha256}`
    );
  }
}

// Event Listeners
toggleApiBtn.addEventListener("click", () => {
  const isHidden = apiPanel.classList.toggle("hidden");
  toggleApiBtn.classList.toggle("active", !isHidden);
  if (!isHidden) apiKeyInput.focus();
});

getApiLink.addEventListener("click", (e) => {
  e.preventDefault();
  tabsCreate({ url: "https://www.virustotal.com/gui/my-apikey" });
});

saveApiBtn.addEventListener("click", async () => {
  try {
    currentApiKey = apiKeyInput.value.trim();
    await storageSet({ [STORAGE_KEYS.API_KEY]: currentApiKey });
    updateApiStatusUi();
    saveApiBtn.textContent = "Saved ✓";
    setTimeout(() => {
      saveApiBtn.textContent = "Save";
      if (currentApiKey) {
        apiPanel.classList.add("hidden");
        toggleApiBtn.classList.remove("active");
      }
    }, 800);
  } catch (err) {
    renderErrorState(null, (err && err.message) || "Failed to save API key.");
  }
});

clearHistoryBtn.addEventListener("click", async () => {
  try {
    historyItems = [];
    await storageSet({ [STORAGE_KEYS.HISTORY]: [] });
    renderHistoryList();
    activeResultEl.classList.add("hidden");
  } catch {}
});

scanTabBtn.addEventListener("click", async () => {
  try {
    const tab = await getActiveHttpTab();
    if (!tab) {
      renderErrorState(null, "This tab is not a scannable HTTP/HTTPS page.");
      return;
    }
    queryInput.value = tab.url;
    triggerScan(tab.url, { forceType: "url" });
  } catch (err) {
    renderErrorState(null, (err && err.message) || "Failed to inspect active tab.");
  }
});

scanDomainBtn.addEventListener("click", async () => {
  try {
    const tab = await getActiveHttpTab();
    if (!tab) {
      renderErrorState(null, "This tab does not have a valid domain name.");
      return;
    }
    const hostname = new URL(tab.url).hostname.replace(/^\[|\]$/g, "");
    queryInput.value = hostname;
    const forceType = isIpAddress(hostname) ? "ip" : "domain";
    triggerScan(hostname, { forceType });
  } catch {
    renderErrorState(null, "Could not parse domain name.");
  }
});

openVtWebBtn.addEventListener("click", async () => {
  openVtWebBtn.disabled = true;
  try {
    const raw = queryInput.value.trim();
    if (raw) {
      const res = await sendRuntimeMessage({ type: "VT_BUILD_GUI_URL", query: raw });
      if (res && res.url && /^https?:\/\//i.test(res.url)) {
        tabsCreate({ url: res.url });
      } else {
        renderErrorState(raw, (res && res.error) || "Could not generate VT Web URL.");
      }
      return;
    }
    const tab = await getActiveHttpTab();
    if (tab && tab.url) {
      const res = await sendRuntimeMessage({ type: "VT_BUILD_GUI_URL", query: tab.url, forceType: "url" });
      if (res && res.url && /^https?:\/\//i.test(res.url)) {
        tabsCreate({ url: res.url });
      } else {
        renderErrorState(tab.url, (res && res.error) || "Could not generate VT Web URL.");
      }
    } else {
      tabsCreate({ url: "https://www.virustotal.com/gui/home/upload" });
    }
  } catch (err) {
    renderErrorState(null, (err && err.message) || "An error occurred while opening VT Web.");
  } finally {
    openVtWebBtn.disabled = false;
  }
});

queryForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const val = queryInput.value.trim();
  if (!val) return;
  triggerScan(val);
});

fileInput.addEventListener("change", () => {
  const file = fileInput.files && fileInput.files[0];
  if (file) handleSelectedFile(file);
});

fileDropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  fileDropzone.classList.add("dragover");
});

fileDropzone.addEventListener("dragleave", () => {
  fileDropzone.classList.remove("dragover");
});

fileDropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  fileDropzone.classList.remove("dragover");
  const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (file) handleSelectedFile(file);
});

historyListEl.addEventListener("click", async (e) => {
  const delBtn = e.target.closest("[data-del-id]");
  if (delBtn) {
    e.stopPropagation();
    const id = delBtn.getAttribute("data-del-id");
    historyItems = historyItems.filter((item) => item.id !== id);
    try {
      await storageSet({ [STORAGE_KEYS.HISTORY]: historyItems });
    } catch {}
    renderHistoryList();
    return;
  }

  const row = e.target.closest("[data-idx]");
  if (row) {
    const idx = Number(row.getAttribute("data-idx"));
    const item = historyItems[idx];
    if (item) {
      queryInput.value = item.query;
      renderResultCard(item);
    }
  }
});

loadState().catch(() => {});
