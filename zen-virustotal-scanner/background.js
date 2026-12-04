const hasBrowser = typeof browser !== "undefined" && browser && browser.runtime;
const ext = hasBrowser ? browser : chrome;
const actionApi = ext.browserAction || ext.action;

const STORAGE_KEYS = {
  API_KEY: "vt_api_key",
  HISTORY: "vt_scan_history",
  SETTINGS: "vt_settings"
};

const MAX_HISTORY_ITEMS = 50;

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
  if (hasBrowser) return browser.tabs.create(createProperties);
  return new Promise((resolve) => chrome.tabs.create(createProperties, (tab) => resolve(tab)));
}

function tabsSendMessage(tabId, message) {
  if (!tabId) return Promise.resolve(null);
  if (hasBrowser) {
    return browser.tabs.sendMessage(tabId, message).catch(() => null);
  }
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, message, (res) => {
      if (chrome.runtime.lastError) resolve(null);
      else resolve(res);
    });
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Defanged IOC (hxxps://, example[.]com) refanger
function refangInput(raw) {
  if (!raw || typeof raw !== "string") return "";
  let s = raw.trim();
  s = s.replace(/^hxxps:\/\//i, "https://");
  s = s.replace(/^hxxp:\/\//i, "http://");
  s = s.replace(/\[\.\]/g, ".");
  s = s.replace(/\(\.\)/g, ".");
  s = s.replace(/\[:\]/g, ":");
  return s;
}

// Base64URL without '=' padding for VirusTotal v3 URL ID
function urlToVtId(urlStr) {
  const bytes = new TextEncoder().encode(urlStr);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256HexFromString(str) {
  const bytes = new TextEncoder().encode(str);
  const hashBuffer = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

function isIpv6(value) {
  const bare = String(value || "").trim().replace(/^\[|\]$/g, "");
  if (!bare || !bare.includes(":") || /\s/.test(bare)) return false;
  try {
    const u = new URL(`http://[${bare}]/`);
    return u.hostname.startsWith("[") && u.hostname.endsWith("]");
  } catch {
    return false;
  }
}

function isSafeHttpUrl(rawUrl) {
  if (typeof rawUrl !== "string") return false;
  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function classifyTarget(rawInput, forceType = null) {
  const cleaned = refangInput(rawInput);
  if (!cleaned) return { valid: false, error: "Empty query." };

  if (forceType === "domain") {
    try {
      const host = (cleaned.includes("://") ? new URL(cleaned).hostname : cleaned.split("/")[0].split(":")[0]).replace(/^\[|\]$/g, "");
      if (host) {
        if (IPV4_RE.test(host) || isIpv6(host)) {
          return { valid: true, type: "ip", query: host };
        }
        return { valid: true, type: "domain", query: host.toLowerCase() };
      }
    } catch {}
  }

  if (forceType === "ip") {
    const bare = cleaned.replace(/^\[|\]$/g, "");
    if (IPV4_RE.test(bare) || isIpv6(bare)) {
      return { valid: true, type: "ip", query: bare };
    }
    return { valid: false, error: "Enter a valid IPv4 or IPv6 address." };
  }

  // Hashes: MD5 (32), SHA-1 (40), SHA-256 (64)
  if (/^[a-fA-F0-9]{64}$/.test(cleaned)) {
    return { valid: true, type: "hash", hashType: "SHA-256", query: cleaned.toLowerCase() };
  }
  if (/^[a-fA-F0-9]{40}$/.test(cleaned)) {
    return { valid: true, type: "hash", hashType: "SHA-1", query: cleaned.toLowerCase() };
  }
  if (/^[a-fA-F0-9]{32}$/.test(cleaned)) {
    return { valid: true, type: "hash", hashType: "MD5", query: cleaned.toLowerCase() };
  }

  // IPv4 / IPv6
  if (IPV4_RE.test(cleaned)) {
    return { valid: true, type: "ip", query: cleaned };
  }
  if (isIpv6(cleaned)) {
    return { valid: true, type: "ip", query: cleaned.replace(/^\[|\]$/g, "") };
  }

  // Explicit HTTP/HTTPS URL
  if (/^https?:\/\//i.test(cleaned)) {
    try {
      const u = new URL(cleaned);
      return { valid: true, type: "url", query: u.href, hostname: u.hostname };
    } catch {
      return { valid: false, error: "Invalid URL format." };
    }
  }

  // Bare Domain (e.g. example.com or sub.example.co.uk)
  if (/^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$/.test(cleaned)) {
    if (forceType === "url") {
      return { valid: true, type: "url", query: `https://${cleaned}/`, hostname: cleaned.toLowerCase() };
    }
    return { valid: true, type: "domain", query: cleaned.toLowerCase() };
  }

  // Domain with path/query without scheme (e.g. example.com/test/file.exe)
  if (/^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}\/.*$/.test(cleaned)) {
    try {
      const u = new URL(`https://${cleaned}`);
      return { valid: true, type: "url", query: u.href, hostname: u.hostname };
    } catch {}
  }

  return {
    valid: false,
    error: "Enter a valid URL, domain, IPv4 address, or file hash (MD5/SHA1/SHA256)."
  };
}

async function buildVtGuiUrl(type, query, dataObj = null) {
  if (type === "hash") {
    const id = (dataObj && dataObj.id) || query;
    return `https://www.virustotal.com/gui/file/${encodeURIComponent(id)}`;
  }
  if (type === "domain") {
    return `https://www.virustotal.com/gui/domain/${encodeURIComponent(query)}`;
  }
  if (type === "ip") {
    return `https://www.virustotal.com/gui/ip-address/${encodeURIComponent(query)}`;
  }
  if (type === "url") {
    if (dataObj && dataObj.id && /^[a-f0-9]{64}$/i.test(dataObj.id)) {
      return `https://www.virustotal.com/gui/url/${dataObj.id}`;
    }
    const urlHash = await sha256HexFromString(query);
    return `https://www.virustotal.com/gui/url/${urlHash}`;
  }
  return `https://www.virustotal.com/gui/search/${encodeURIComponent(query)}`;
}

async function vtApiFetch(endpoint, apiKey, options = {}) {
  const url = `https://www.virustotal.com/api/v3${endpoint}`;
  const headers = Object.assign(
    {
      "x-apikey": apiKey,
      Accept: "application/json"
    },
    options.headers || {}
  );

  const response = await fetch(url, {
    method: options.method || "GET",
    headers,
    body: options.body || undefined
  });

  let json = null;
  try {
    json = await response.json();
  } catch {}

  if (!response.ok) {
    const errCode = json && json.error && json.error.code ? json.error.code : `HTTP_${response.status}`;
    const errMsg =
      json && json.error && json.error.message
        ? json.error.message
        : `VirusTotal API error (${response.status})`;
    const error = new Error(errMsg);
    error.status = response.status;
    error.code = errCode;
    throw error;
  }

  return json;
}

async function formatVtResponse(classified, apiData, extra = {}) {
  const data = apiData && apiData.data ? apiData.data : {};
  const attr = data.attributes || {};
  const rawStats = attr.last_analysis_stats || attr.stats || {};

  const malicious = Number(rawStats.malicious || 0);
  const suspicious = Number(rawStats.suspicious || 0);
  const harmless = Number(rawStats.harmless || 0);
  const undetected = Number(rawStats.undetected || 0);
  const timeout = Number(rawStats.timeout || 0);
  const total = malicious + suspicious + harmless + undetected + timeout;

  let verdict = "clean";
  if (malicious > 0) verdict = "malicious";
  else if (suspicious > 0) verdict = "suspicious";
  else if (total === 0) verdict = "unknown";

  const resultsMap = attr.last_analysis_results || attr.results || {};
  const detections = [];
  for (const [engineName, info] of Object.entries(resultsMap)) {
    if (!info) continue;
    if (info.category === "malicious" || info.category === "suspicious") {
      detections.push({
        engine: engineName,
        category: info.category,
        result: info.result || info.category
      });
    }
  }
  detections.sort((a, b) => {
    if (a.category === b.category) return a.engine.localeCompare(b.engine);
    return a.category === "malicious" ? -1 : 1;
  });

  const vtGuiUrl = await buildVtGuiUrl(classified.type, classified.query, data);

  const meta = {};
  if (classified.type === "hash") {
    meta.fileName = extra.fileName || attr.meaningful_name || (attr.names && attr.names[0]) || null;
    meta.typeDescription = attr.type_description || null;
    meta.size = attr.size || extra.fileSize || null;
    meta.sha256 = attr.sha256 || data.id || classified.query;
    meta.md5 = attr.md5 || null;
  } else if (classified.type === "url") {
    meta.finalUrl = attr.last_final_url || attr.url || classified.query;
    meta.title = attr.title || null;
    meta.httpCode = attr.last_http_response_code || null;
  } else if (classified.type === "domain") {
    meta.registrar = attr.registrar || null;
    meta.categories = attr.categories ? Object.values(attr.categories).slice(0, 3) : [];
  } else if (classified.type === "ip") {
    meta.country = attr.country || null;
    meta.asOwner = attr.as_owner || null;
    meta.asn = attr.asn || null;
  }

  return {
    id: `${classified.type}:${classified.query}`,
    targetType: classified.type,
    hashType: classified.hashType || null,
    query: classified.query,
    displayTitle: extra.fileName || meta.fileName || classified.query,
    stats: {
      malicious,
      suspicious,
      harmless,
      undetected,
      timeout,
      total
    },
    verdict,
    detections: detections.slice(0, 25),
    reputation: typeof attr.reputation === "number" ? attr.reputation : null,
    lastAnalysisDate: attr.last_analysis_date || attr.date || null,
    analysisStatus:
      total === 0
        ? extra.analysisStatus && extra.analysisStatus !== "completed"
          ? extra.analysisStatus
          : "queued"
        : "completed",
    notFound: false,
    meta,
    vtGuiUrl,
    scannedAt: Date.now()
  };
}

async function saveToHistory(resultItem) {
  if (!resultItem || !resultItem.query) return;
  const store = await storageGet([STORAGE_KEYS.HISTORY]);
  const list = Array.isArray(store[STORAGE_KEYS.HISTORY]) ? store[STORAGE_KEYS.HISTORY] : [];
  const filtered = list.filter((item) => item.id !== resultItem.id);
  filtered.unshift(resultItem);
  if (filtered.length > MAX_HISTORY_ITEMS) {
    filtered.length = MAX_HISTORY_ITEMS;
  }
  await storageSet({ [STORAGE_KEYS.HISTORY]: filtered });
}

function updateTabBadge(tabId, result) {
  if (!actionApi || !tabId) return;
  try {
    if (!result || result.notFound || result.verdict === "unknown") {
      Promise.resolve(actionApi.setBadgeText({ tabId, text: "?" })).catch(() => {});
      Promise.resolve(actionApi.setBadgeBackgroundColor({ tabId, color: "#565f89" })).catch(() => {});
      return;
    }
    const mal = result.stats.malicious;
    const susp = result.stats.suspicious;
    if (mal > 0) {
      Promise.resolve(actionApi.setBadgeText({ tabId, text: String(mal) })).catch(() => {});
      Promise.resolve(actionApi.setBadgeBackgroundColor({ tabId, color: "#f7768e" })).catch(() => {});
    } else if (susp > 0) {
      Promise.resolve(actionApi.setBadgeText({ tabId, text: String(susp) })).catch(() => {});
      Promise.resolve(actionApi.setBadgeBackgroundColor({ tabId, color: "#e0af68" })).catch(() => {});
    } else {
      Promise.resolve(actionApi.setBadgeText({ tabId, text: "0" })).catch(() => {});
      Promise.resolve(actionApi.setBadgeBackgroundColor({ tabId, color: "#9ece6a" })).catch(() => {});
    }
  } catch {}
}

async function performVtScan(rawInput, options = {}) {
  const { forceType = null, forceRefresh = false, fileName = null, fileSize = null, tabId = null } = options;

  const classified = classifyTarget(rawInput, forceType);
  if (!classified.valid) {
    throw new Error(classified.error);
  }

  const store = await storageGet([STORAGE_KEYS.API_KEY]);
  const apiKey = (store[STORAGE_KEYS.API_KEY] || "").trim();

  if (!apiKey) {
    const vtGuiUrl = await buildVtGuiUrl(classified.type, classified.query);
    const err = new Error("VirusTotal API key is not configured. Enter your free API key in the extension menu (🔑) or open directly in VT Web.");
    err.code = "NO_API_KEY";
    err.vtGuiUrl = vtGuiUrl;
    err.classified = classified;
    throw err;
  }

  let result = null;

  if (classified.type === "url") {
    const vtId = urlToVtId(classified.query);
    let needPostScan = forceRefresh;

    if (!forceRefresh) {
      try {
        const res = await vtApiFetch(`/urls/${vtId}`, apiKey);
        result = await formatVtResponse(classified, res, { fileName });
        // If VT already has this URL queued (0/0 stats), wait briefly and re-fetch once without re-submitting
        if (result.stats.total === 0) {
          await sleep(5000);
          try {
            const retryRes = await vtApiFetch(`/urls/${vtId}`, apiKey);
            result = await formatVtResponse(classified, retryRes, { fileName, analysisStatus: "queued" });
          } catch {}
        }
      } catch (err) {
        if (err.status === 404) {
          needPostScan = true;
        } else {
          throw err;
        }
      }
    }

    if (needPostScan) {
      const formBody = new URLSearchParams({ url: classified.query }).toString();
      const submitRes = await vtApiFetch("/urls", apiKey, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: formBody
      });

      const analysisId = submitRes && submitRes.data && submitRes.data.id;
      let analysisData = null;
      let analysisStatus = "queued";

      if (forceRefresh && analysisId) {
        // Rescan on existing URL: poll /analyses/{id} with free-tier-safe delays (max 4 reqs total)
        const delays = [6000, 8000];
        for (const delay of delays) {
          await sleep(delay);
          try {
            const pollRes = await vtApiFetch(`/analyses/${encodeURIComponent(analysisId)}`, apiKey);
            analysisData = pollRes;
            analysisStatus =
              pollRes && pollRes.data && pollRes.data.attributes && pollRes.data.attributes.status
                ? pollRes.data.attributes.status
                : "queued";
            if (analysisStatus === "completed") break;
          } catch (pollErr) {
            if (pollErr && pollErr.status === 429) break;
          }
        }

        if (analysisStatus === "completed") {
          try {
            const urlRes = await vtApiFetch(`/urls/${vtId}`, apiKey);
            result = await formatVtResponse(classified, urlRes, { fileName, analysisStatus });
          } catch {
            if (analysisData) {
              result = await formatVtResponse(classified, analysisData, { fileName, analysisStatus });
            }
          }
        } else if (analysisData) {
          result = await formatVtResponse(classified, analysisData, { fileName, analysisStatus });
        }
      } else {
        // Brand-new URL (404 previously): wait for VT engines and fetch /urls/{vtId} directly (max 4 reqs total)
        const delays = [6000, 8000];
        let lastUrlRes = null;
        for (const delay of delays) {
          await sleep(delay);
          try {
            const urlRes = await vtApiFetch(`/urls/${vtId}`, apiKey);
            lastUrlRes = urlRes;
            const candidate = await formatVtResponse(classified, urlRes, { fileName, analysisStatus: "queued" });
            if (candidate.stats.total > 0) {
              result = candidate;
              break;
            }
          } catch (pollErr) {
            if (pollErr && pollErr.status === 429) break;
          }
        }

        if (!result && lastUrlRes) {
          result = await formatVtResponse(classified, lastUrlRes, { fileName, analysisStatus: "queued" });
        }
      }

      if (!result) {
        const vtGuiUrl = await buildVtGuiUrl("url", classified.query);
        result = {
          id: `url:${classified.query}`,
          targetType: "url",
          hashType: null,
          query: classified.query,
          displayTitle: fileName || classified.query,
          stats: { malicious: 0, suspicious: 0, harmless: 0, undetected: 0, timeout: 0, total: 0 },
          verdict: "unknown",
          detections: [],
          reputation: null,
          lastAnalysisDate: null,
          analysisStatus: "queued",
          notFound: false,
          meta: { finalUrl: classified.query },
          vtGuiUrl,
          scannedAt: Date.now()
        };
      }
    }
  } else if (classified.type === "domain") {
    const res = await vtApiFetch(`/domains/${encodeURIComponent(classified.query)}`, apiKey);
    result = await formatVtResponse(classified, res);
  } else if (classified.type === "ip") {
    const res = await vtApiFetch(`/ip_addresses/${encodeURIComponent(classified.query)}`, apiKey);
    result = await formatVtResponse(classified, res);
  } else if (classified.type === "hash") {
    if (forceRefresh) {
      try {
        await vtApiFetch(`/files/${encodeURIComponent(classified.query)}/analyse`, apiKey, {
          method: "POST"
        });
        await sleep(1800);
      } catch {}
    }
    try {
      const res = await vtApiFetch(`/files/${encodeURIComponent(classified.query)}`, apiKey);
      result = await formatVtResponse(classified, res, { fileName, fileSize });
    } catch (err) {
      if (err.status === 404) {
        const vtGuiUrl = await buildVtGuiUrl("hash", classified.query);
        result = {
          id: `hash:${classified.query}`,
          targetType: "hash",
          hashType: classified.hashType,
          query: classified.query,
          displayTitle: fileName || classified.query,
          stats: { malicious: 0, suspicious: 0, harmless: 0, undetected: 0, timeout: 0, total: 0 },
          verdict: "unknown",
          detections: [],
          reputation: null,
          lastAnalysisDate: null,
          analysisStatus: "not_found",
          notFound: true,
          meta: {
            fileName: fileName || null,
            size: fileSize || null,
            sha256: classified.query
          },
          vtGuiUrl,
          scannedAt: Date.now()
        };
      } else {
        throw err;
      }
    }
  }

  if (result) {
    await saveToHistory(result);
    if (tabId) updateTabBadge(tabId, result);
  }

  return result;
}

let menuSetupPromise = Promise.resolve();

function setupContextMenus() {
  if (!ext.contextMenus) return Promise.resolve();
  menuSetupPromise = menuSetupPromise
    .then(async () => {
      if (hasBrowser) {
        await browser.contextMenus.removeAll();
      } else {
        await new Promise((resolve) => ext.contextMenus.removeAll(resolve));
      }

      ext.contextMenus.create({
        id: "vt-scan-link",
        title: "🛡️ Scan Link with VirusTotal",
        contexts: ["link"]
      });

      ext.contextMenus.create({
        id: "vt-scan-selection",
        title: "🛡️ Query Selection on VirusTotal: \"%s\"",
        contexts: ["selection"]
      });

      ext.contextMenus.create({
        id: "vt-scan-page",
        title: "🛡️ Scan This Page with VirusTotal",
        contexts: ["page"]
      });

      ext.contextMenus.create({
        id: "vt-scan-domain",
        title: "🛡️ Scan Page Domain with VirusTotal",
        contexts: ["page"]
      });
    })
    .catch(() => {});
  return menuSetupPromise;
}

setupContextMenus();

ext.runtime.onInstalled.addListener(() => {
  setupContextMenus();
});

ext.runtime.onStartup.addListener(() => {
  setupContextMenus();
});

async function runContextScan(tabId, rawTarget, forceType, label) {
  if (tabId) {
    await tabsSendMessage(tabId, {
      type: "VT_OVERLAY_LOADING",
      query: rawTarget,
      label
    });
  }

  try {
    const result = await performVtScan(rawTarget, { forceType, tabId });
    if (tabId) {
      await tabsSendMessage(tabId, {
        type: "VT_OVERLAY_RESULT",
        result
      });
    }
  } catch (err) {
    if (tabId) {
      const sent = await tabsSendMessage(tabId, {
        type: "VT_OVERLAY_ERROR",
        query: rawTarget,
        error: err.message || "An error occurred during the scan.",
        code: err.code || null,
        vtGuiUrl: err.vtGuiUrl || null
      });
      // If content script cannot run on restricted page and no API key, open VT GUI directly
      if (!sent && err.vtGuiUrl) {
        Promise.resolve(tabsCreate({ url: err.vtGuiUrl })).catch(() => {});
      }
    } else if (err.vtGuiUrl) {
      Promise.resolve(tabsCreate({ url: err.vtGuiUrl })).catch(() => {});
    }
  }
}

ext.contextMenus.onClicked.addListener((info, tab) => {
  const tabId = tab && tab.id ? tab.id : null;

  if (info.menuItemId === "vt-scan-link" && info.linkUrl) {
    runContextScan(tabId, info.linkUrl, "url", "Scanning link...");
  } else if (info.menuItemId === "vt-scan-selection" && info.selectionText) {
    runContextScan(tabId, info.selectionText, null, "Querying selection...");
  } else if (info.menuItemId === "vt-scan-page") {
    const pageUrl = info.pageUrl || (tab && tab.url);
    if (pageUrl) {
      runContextScan(tabId, pageUrl, "url", "Scanning page URL...");
    }
  } else if (info.menuItemId === "vt-scan-domain") {
    const pageUrl = info.pageUrl || (tab && tab.url);
    if (pageUrl) {
      runContextScan(tabId, pageUrl, "domain", "Scanning domain...");
    }
  }
});

if (ext.commands && ext.commands.onCommand) {
  ext.commands.onCommand.addListener(async (command) => {
    try {
      if (command === "scan-current-url") {
        const tabs = await tabsQuery({ active: true, currentWindow: true });
        const activeTab = tabs && tabs[0];
        if (activeTab && activeTab.id && activeTab.url) {
          runContextScan(activeTab.id, activeTab.url, "url", "Scanning active tab...");
        }
      }
    } catch {}
  });
}

ext.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === "VT_SCAN_REQUEST") {
    performVtScan(message.query, {
      forceType: message.forceType || null,
      forceRefresh: Boolean(message.forceRefresh),
      fileName: message.fileName || null,
      fileSize: message.fileSize || null,
      tabId: message.tabId || (sender && sender.tab && sender.tab.id) || null
    })
      .then((result) => sendResponse({ ok: true, result }))
      .catch((err) =>
        sendResponse({
          ok: false,
          error: err.message || "Unknown error",
          code: err.code || null,
          vtGuiUrl: err.vtGuiUrl || null
        })
      );
    return true;
  }

  if (message.type === "VT_BUILD_GUI_URL") {
    const classified = classifyTarget(message.query, message.forceType || null);
    if (!classified.valid) {
      sendResponse({
        ok: true,
        url: `https://www.virustotal.com/gui/search/${encodeURIComponent(message.query || "")}`
      });
      return false;
    }
    buildVtGuiUrl(classified.type, classified.query)
      .then((url) => sendResponse({ ok: true, url, classified }))
      .catch(() =>
        sendResponse({
          ok: true,
          url: `https://www.virustotal.com/gui/search/${encodeURIComponent(classified.query)}`
        })
      );
    return true;
  }

  if (message.type === "VT_OPEN_TAB" && message.url) {
    if (!isSafeHttpUrl(message.url)) {
      sendResponse({ ok: false, error: "Invalid URL scheme." });
      return false;
    }
    Promise.resolve(tabsCreate({ url: message.url.trim() })).catch(() => {});
    sendResponse({ ok: true });
    return false;
  }

  return false;
});
