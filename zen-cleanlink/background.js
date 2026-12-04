(() => {
  const hasBrowser = typeof browser !== "undefined" && browser && browser.runtime;
  const ext = hasBrowser ? browser : chrome;

  const HISTORY_KEY = "cleanlink_history";
  const STATE_KEY = "cleanlink_state";
  const MAX_HISTORY = 40;

  const GLOBAL_TRACKING_PARAMS = new Set([
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "utm_id",
    "utm_name",
    "utm_reader",
    "utm_viz_id",
    "utm_pubreferrer",
    "utm_swu",
    "fbclid",
    "gclid",
    "dclid",
    "msclkid",
    "twclid",
    "ttclid",
    "igshid",
    "mc_eid",
    "mc_cid",
    "yclid",
    "_hsenc",
    "_hsmi",
    "mkt_tok",
    "rb_clickid",
    "s_kwcid",
    "trk",
    "trkinfo",
    "ref_src",
    "ref_url",
    "vero_conv",
    "vero_id",
    "oly_enc_id",
    "oly_anon_id",
    "_openstat",
    "wickedid",
    "soc_src",
    "soc_trk",
    "nr_email_referer"
  ]);

  const HOST_SPECIFIC_PARAMS = {
    "youtube.com": ["si", "feature", "pp", "kw"],
    "youtu.be": ["si", "feature"],
    "open.spotify.com": ["si", "nd", "context"],
    "spotify.com": ["si"],
    "instagram.com": ["igsh", "igshid"],
    "x.com": ["s", "t"],
    "twitter.com": ["s", "t"],
    "amazon.com": ["psc", "linkCode", "tag", "ref", "ref_", "pf_rd_r", "pf_rd_p", "pd_rd_r", "pd_rd_w", "pd_rd_wg"],
    "amazon.com.tr": ["psc", "linkCode", "tag", "ref", "ref_", "pf_rd_r", "pf_rd_p", "pd_rd_r", "pd_rd_w", "pd_rd_wg"],
    "linkedin.com": ["rcm", "originalSubdomain", "lipi", "licu"]
  };

  const SHORTENER_DOMAINS = new Set([
    "bit.ly",
    "t.co",
    "lnkd.in",
    "tinyurl.com",
    "rb.gy",
    "is.gd",
    "buff.ly",
    "ow.ly",
    "cutt.ly",
    "shorturl.at",
    "rebrand.ly",
    "redd.it",
    "v.gd",
    "tiny.cc",
    "bl.ink",
    "s.id"
  ]);

  let configState = {
    enabled: true,
    totalStripped: 0,
    whitelist: []
  };

  const tabCounts = new Map();
  let storageWriteQueue = Promise.resolve();
  let activeUnshortenCount = 0;
  let configReady = Promise.resolve();

  function enqueueStorageWrite(fn) {
    const next = storageWriteQueue.then(() => fn());
    storageWriteQueue = next.catch(() => {});
    return next;
  }

  function isPrivateIpv4(ip) {
    const parts = ip.split(".");
    if (parts.length !== 4) return false;
    const nums = parts.map((p) => Number(p));
    if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
    const [a, b] = nums;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10
    if (a === 127) return true; // 127.0.0.0/8
    if (a === 169 && b === 254) return true; // 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  function isPrivateOrLocalHost(hostname) {
    let host = String(hostname || "").trim().toLowerCase();
    if (!host) return true;
    if (host.startsWith("[") && host.endsWith("]")) {
      host = host.slice(1, -1);
    }
    host = host.replace(/\.+$/, "");
    if (!host) return true;

    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host.endsWith(".localdomain") ||
      host.endsWith(".intranet") ||
      host.endsWith(".lan") ||
      host.endsWith(".home.arpa")
    ) {
      return true;
    }

    if (host.includes(":")) {
      const bare = host.split("%")[0];
      if (bare === "::" || bare === "::1" || bare === "0:0:0:0:0:0:0:1") {
        return true;
      }
      if (bare.startsWith("::ffff:")) {
        const mapped = bare.slice(7);
        if (isPrivateIpv4(mapped)) return true;
        const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(mapped);
        if (hexMatch) {
          const hi = parseInt(hexMatch[1], 16);
          const lo = parseInt(hexMatch[2], 16);
          const dotted = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
          if (isPrivateIpv4(dotted)) return true;
        }
      }
      const firstHextet = bare.split(":")[0];
      if (/^fe[89ab][0-9a-f]?$/i.test(firstHextet)) return true; // fe80::/10
      if (/^f[cd][0-9a-f]{2}$/i.test(firstHextet)) return true; // fc00::/7
      return false;
    }

    if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host)) {
      return isPrivateIpv4(host);
    }

    // Reject single-label hostnames (e.g., intranet, router)
    if (!host.includes(".")) {
      return true;
    }

    return false;
  }

  function isPrivateOrLocalUrl(rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return true;
      }
      return isPrivateOrLocalHost(parsed.hostname);
    } catch (_) {
      return true;
    }
  }

  function storageGet(keys) {
    if (hasBrowser) {
      return browser.storage.local.get(keys);
    }
    return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
  }

  function storageSet(obj) {
    if (hasBrowser) {
      return browser.storage.local.set(obj);
    }
    return new Promise((resolve) => chrome.storage.local.set(obj, resolve));
  }

  function normalizeHost(hostname) {
    return String(hostname || "")
      .toLowerCase()
      .replace(/^www\./, "");
  }

  function isWhitelisted(hostname) {
    const clean = normalizeHost(hostname);
    if (!clean) return false;
    return configState.whitelist.some(
      (w) => clean === w || clean.endsWith(`.${w}`)
    );
  }

  async function loadConfig() {
    const data = await storageGet([STATE_KEY]);
    if (data && data[STATE_KEY]) {
      configState = {
        enabled: data[STATE_KEY].enabled !== false,
        totalStripped: Number(data[STATE_KEY].totalStripped) || 0,
        whitelist: Array.isArray(data[STATE_KEY].whitelist)
          ? data[STATE_KEY].whitelist
          : []
      };
    } else {
      const snapshot = {
        enabled: configState.enabled,
        totalStripped: configState.totalStripped,
        whitelist: [...configState.whitelist]
      };
      await enqueueStorageWrite(() => storageSet({ [STATE_KEY]: snapshot }));
    }
  }

  async function saveConfig() {
    await configReady;
    return enqueueStorageWrite(() =>
      storageSet({
        [STATE_KEY]: {
          enabled: configState.enabled,
          totalStripped: configState.totalStripped,
          whitelist: [...configState.whitelist]
        }
      })
    );
  }

  function incrementStrippedAndSave(countAdded) {
    return enqueueStorageWrite(async () => {
      await configReady;
      configState.totalStripped += countAdded;
      await storageSet({
        [STATE_KEY]: {
          enabled: configState.enabled,
          totalStripped: configState.totalStripped,
          whitelist: [...configState.whitelist]
        }
      });
    });
  }

  function updateBadge(tabId, count) {
    if (typeof tabId !== "number" || tabId < 0) return;
    const text = count > 0 ? String(count) : "";
    try {
      Promise.resolve(ext.browserAction.setBadgeText({ tabId, text })).catch(() => {});
      if (count > 0) {
        Promise.resolve(
          ext.browserAction.setBadgeBackgroundColor({
            tabId,
            color: "#7aa2f7"
          })
        ).catch(() => {});
      }
    } catch (_) {
      // Ignore badge errors on closed tabs
    }
  }

  function unwrapRedirectWrapper(rawUrl) {
    let current = rawUrl;
    const unwrappedChain = [];
    for (let depth = 0; depth < 4; depth++) {
      let parsed;
      try {
        parsed = new URL(current);
      } catch (_) {
        break;
      }
      const host = normalizeHost(parsed.hostname);
      const path = parsed.pathname;
      let extracted = null;

      if (
        /^(www\.)?google\.(?:com(?:\.[a-z]{2})?|co\.[a-z]{2}|[a-z]{2,3})$/i.test(parsed.hostname) &&
        (path === "/url" || path === "/interstitial")
      ) {
        extracted = parsed.searchParams.get("q") || parsed.searchParams.get("url");
      } else if (host === "youtu.be" && path.length > 1) {
        const videoId = path.slice(1).split("/")[0];
        if (videoId) {
          const ytUrl = new URL("https://www.youtube.com/watch");
          ytUrl.searchParams.set("v", videoId);
          for (const [k, v] of parsed.searchParams.entries()) {
            if (k !== "v") ytUrl.searchParams.append(k, v);
          }
          if (parsed.hash) ytUrl.hash = parsed.hash;
          extracted = ytUrl.toString();
        }
      } else if (
        (host === "l.facebook.com" ||
          host === "lm.facebook.com" ||
          host === "l.instagram.com" ||
          host === "l.messenger.com") &&
        path.startsWith("/l.php")
      ) {
        extracted = parsed.searchParams.get("u");
      } else if (host === "youtube.com" && path.startsWith("/redirect")) {
        extracted = parsed.searchParams.get("q");
      } else if (
        host === "steamcommunity.com" &&
        path.startsWith("/linkfilter")
      ) {
        extracted = parsed.searchParams.get("url") || parsed.searchParams.get("u");
      } else if (host === "out.reddit.com") {
        extracted = parsed.searchParams.get("url");
      } else if (
        host === "linkedin.com" &&
        (path.startsWith("/safety/go") || path.startsWith("/redir/redirect"))
      ) {
        extracted = parsed.searchParams.get("url");
      } else if (host === "vk.com" && path === "/away.php") {
        extracted = parsed.searchParams.get("to");
      }

      if (extracted && /^https?:\/\//i.test(extracted) && extracted !== current) {
        unwrappedChain.push({ from: current, to: extracted, type: "wrapper" });
        current = extracted;
      } else {
        break;
      }
    }
    return { url: current, unwrappedChain };
  }

  function stripTrackingFromUrl(rawUrl) {
    const unwrapRes = unwrapRedirectWrapper(rawUrl);
    let parsed;
    try {
      parsed = new URL(unwrapRes.url);
    } catch (_) {
      return {
        originalUrl: rawUrl,
        cleanUrl: rawUrl,
        removedParams: [],
        unwrapped: unwrapRes.unwrappedChain.length > 0,
        unwrappedChain: unwrapRes.unwrappedChain,
        changed: false
      };
    }

    const host = normalizeHost(parsed.hostname);
    const hostExtra = new Set();
    Object.keys(HOST_SPECIFIC_PARAMS).forEach((domainKey) => {
      if (host === domainKey || host.endsWith(`.${domainKey}`)) {
        HOST_SPECIFIC_PARAMS[domainKey].forEach((p) =>
          hostExtra.add(p.toLowerCase())
        );
      }
    });

    const removedParams = [];
    const keysToDelete = [];

    for (const [key] of parsed.searchParams.entries()) {
      const lower = key.toLowerCase();
      if (
        GLOBAL_TRACKING_PARAMS.has(lower) ||
        lower.startsWith("utm_") ||
        hostExtra.has(lower)
      ) {
        keysToDelete.push(key);
        if (!removedParams.includes(key)) {
          removedParams.push(key);
        }
      }
    }

    keysToDelete.forEach((k) => parsed.searchParams.delete(k));

    const cleanUrl = parsed.toString();
    return {
      originalUrl: rawUrl,
      cleanUrl,
      removedParams,
      unwrapped: unwrapRes.unwrappedChain.length > 0,
      unwrappedChain: unwrapRes.unwrappedChain,
      changed: removedParams.length > 0 || unwrapRes.unwrappedChain.length > 0
    };
  }

  const cleanUrlSync = stripTrackingFromUrl;

  function isShortenerUrl(rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      const host = normalizeHost(parsed.hostname);
      return SHORTENER_DOMAINS.has(host) && parsed.pathname.length > 1;
    } catch (_) {
      return false;
    }
  }

  async function resolveAndCleanUrl(rawUrl, options = { unshorten: true }) {
    const initialUnwrap = unwrapRedirectWrapper(rawUrl);
    let workingUrl = initialUnwrap.url;
    const hops = [...initialUnwrap.unwrappedChain];
    let resolvedViaNetwork = false;

    if (options.unshorten !== false && !isPrivateOrLocalUrl(workingUrl)) {
      let shouldResolve = isShortenerUrl(workingUrl);
      // Also allow resolving any public URL when explicitly requested via unshorten action
      if (options.forceResolve || shouldResolve) {
        activeUnshortenCount += 1;
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 7000);
          let resp;
          try {
            resp = await fetch(workingUrl, {
              method: "HEAD",
              redirect: "follow",
              credentials: "omit",
              signal: controller.signal
            });
            if (resp.status === 405 || resp.status === 403 || resp.status === 501) {
              resp = await fetch(workingUrl, {
                method: "GET",
                redirect: "follow",
                credentials: "omit",
                signal: controller.signal
              });
            }
          } catch (_) {
            if (!controller.signal.aborted && !isPrivateOrLocalUrl(workingUrl)) {
              resp = await fetch(workingUrl, {
                method: "GET",
                redirect: "follow",
                credentials: "omit",
                signal: controller.signal
              });
            }
          } finally {
            clearTimeout(timer);
          }

          if (
            resp &&
            resp.url &&
            /^https?:\/\//i.test(resp.url) &&
            !isPrivateOrLocalUrl(resp.url) &&
            resp.url !== workingUrl
          ) {
            hops.push({ from: workingUrl, to: resp.url, type: "redirect" });
            workingUrl = resp.url;
            resolvedViaNetwork = true;
          }
        } catch (_) {
          // Network resolution fallback: keep current workingUrl
        } finally {
          activeUnshortenCount = Math.max(0, activeUnshortenCount - 1);
        }
      }
    }

    const stripped = cleanUrlSync(workingUrl);
    const allRemoved = [...stripped.removedParams];

    // Also inspect original URL params in case redirect stripped or carried them
    try {
      const origParsed = new URL(rawUrl);
      for (const [k] of origParsed.searchParams.entries()) {
        const lower = k.toLowerCase();
        if (GLOBAL_TRACKING_PARAMS.has(lower) || lower.startsWith("utm_")) {
          if (!allRemoved.includes(k)) allRemoved.push(k);
        }
      }
    } catch (_) {}

    const finalCleanUrl = stripped.cleanUrl;
    const allHops = [...hops, ...stripped.unwrappedChain];
    const changed = allRemoved.length > 0 || allHops.length > 0;

    const record = {
      originalUrl: rawUrl,
      resolvedUrl: workingUrl,
      cleanUrl: finalCleanUrl,
      removedParams: allRemoved,
      unwrapped: allHops.length > 0,
      resolvedViaNetwork,
      hops: allHops,
      changed,
      timestamp: Date.now()
    };

    if (options.saveHistory !== false) {
      if (record.changed || options.saveHistory) {
        await appendHistory(record);
      }
      if (allRemoved.length > 0) {
        await incrementStrippedAndSave(allRemoved.length);
      }
    }

    return record;
  }

  async function appendHistory(item) {
    return enqueueStorageWrite(async () => {
      const data = await storageGet([HISTORY_KEY]);
      const list = Array.isArray(data[HISTORY_KEY]) ? data[HISTORY_KEY] : [];
      const filtered = list.filter(
        (entry) =>
          !(
            entry.originalUrl === item.originalUrl &&
            entry.cleanUrl === item.cleanUrl
          )
      );
      filtered.unshift({
        originalUrl: item.originalUrl,
        cleanUrl: item.cleanUrl,
        removedParams: item.removedParams || [],
        unwrapped: Boolean(item.unwrapped),
        timestamp: item.timestamp || Date.now()
      });
      await storageSet({
        [HISTORY_KEY]: filtered.slice(0, MAX_HISTORY)
      });
    });
  }

  function sendTabMessage(tabId, payload) {
    if (typeof tabId !== "number" || tabId < 0) return Promise.resolve(null);
    if (hasBrowser) {
      return browser.tabs.sendMessage(tabId, payload).catch(() => null);
    }
    return new Promise((resolve) => {
      chrome.tabs.sendMessage(tabId, payload, (res) => {
        if (chrome.runtime.lastError) resolve(null);
        else resolve(res);
      });
    });
  }

  async function copyTextToClipboard(text, tabId) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {}
    }
    if (typeof tabId === "number" && tabId >= 0) {
      const res = await sendTabMessage(tabId, {
        type: "CLEANLINK_COPY_TEXT",
        text
      });
      if (res && res.ok) return true;
    }
    return false;
  }

  // Automatic Tracker Stripper & SSRF Redirect Guard via webRequest.onBeforeRequest
  const extBaseUrl = ext.runtime && ext.runtime.getURL ? ext.runtime.getURL("") : "";
  ext.webRequest.onBeforeRequest.addListener(
    (details) => {
      if (
        activeUnshortenCount > 0 &&
        details.tabId === -1 &&
        (!details.originUrl || (extBaseUrl && details.originUrl.startsWith(extBaseUrl))) &&
        isPrivateOrLocalUrl(details.url)
      ) {
        return { cancel: true };
      }

      if (!configState.enabled) return {};
      if (details.method && details.method.toUpperCase() !== "GET") {
        return {};
      }
      if (details.type !== "main_frame" && details.type !== "sub_frame") {
        return {};
      }
      let parsed;
      try {
        parsed = new URL(details.url);
      } catch (_) {
        return {};
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return {};
      }
      if (isWhitelisted(parsed.hostname)) {
        return {};
      }

      const result = cleanUrlSync(details.url);
      if (result.changed && result.cleanUrl !== details.url) {
        const countAdded = Math.max(1, result.removedParams.length);
        Promise.resolve(incrementStrippedAndSave(countAdded)).catch(() => {});

        if (details.tabId >= 0) {
          const prev = tabCounts.get(details.tabId) || 0;
          const next = prev + countAdded;
          tabCounts.set(details.tabId, next);
          updateBadge(details.tabId, next);
        }

        Promise.resolve(
          appendHistory({
            originalUrl: details.url,
            cleanUrl: result.cleanUrl,
            removedParams: result.removedParams,
            unwrapped: result.unwrapped,
            timestamp: Date.now()
          })
        ).catch(() => {});

        return { redirectUrl: result.cleanUrl };
      }
      return {};
    },
    { urls: ["<all_urls>"], types: ["main_frame", "sub_frame", "xmlhttprequest", "other"] },
    ["blocking"]
  );

  ext.tabs.onRemoved.addListener((tabId) => {
    tabCounts.delete(tabId);
  });

  let menuSetupPromise = Promise.resolve();

  function setupContextMenus() {
    if (!ext.contextMenus) return;
    menuSetupPromise = menuSetupPromise
      .then(async () => {
        if (hasBrowser) {
          await browser.contextMenus.removeAll();
        } else {
          await new Promise((resolve) => ext.contextMenus.removeAll(resolve));
        }
        ext.contextMenus.create({
          id: "cleanlink-unshorten-link",
          title: "🔗 CleanLink: Unshorten & Clean Link",
          contexts: ["link"]
        });
        ext.contextMenus.create({
          id: "cleanlink-copy-clean",
          title: "📋 CleanLink: Copy Clean Link",
          contexts: ["link", "page"]
        });
      })
      .catch(() => {});
  }

  if (ext.contextMenus && ext.contextMenus.onClicked) {
    ext.contextMenus.onClicked.addListener(async (info, tab) => {
      try {
        const tabId = tab && typeof tab.id === "number" ? tab.id : -1;
        const targetUrl = info.linkUrl || info.pageUrl || (tab && tab.url) || "";
        if (!targetUrl) return;

        if (info.menuItemId === "cleanlink-unshorten-link") {
          await sendTabMessage(tabId, {
            type: "CLEANLINK_TOAST_LOADING",
            originalUrl: targetUrl
          });
          const res = await resolveAndCleanUrl(targetUrl, {
            unshorten: true,
            forceResolve: true,
            saveHistory: true
          });
          await sendTabMessage(tabId, {
            type: "CLEANLINK_TOAST_RESULT",
            result: res,
            copied: false
          });
        } else if (info.menuItemId === "cleanlink-copy-clean") {
          const res = await resolveAndCleanUrl(targetUrl, {
            unshorten: true,
            forceResolve: false,
            saveHistory: true
          });
          await copyTextToClipboard(res.cleanUrl, tabId);
          await sendTabMessage(tabId, {
            type: "CLEANLINK_TOAST_RESULT",
            result: res,
            copied: true
          });
        }
      } catch (_) {}
    });
  }

  if (ext.commands && ext.commands.onCommand) {
    ext.commands.onCommand.addListener(async (command) => {
      try {
        if (command === "clean-current-url") {
          const tabs = hasBrowser
            ? await browser.tabs.query({ active: true, currentWindow: true })
            : await new Promise((resolve) =>
                chrome.tabs.query({ active: true, currentWindow: true }, (t) => resolve(t || []))
              );
          const activeTab = tabs && tabs[0];
          if (!activeTab || !activeTab.url) return;
          const res = await resolveAndCleanUrl(activeTab.url, {
            unshorten: false,
            saveHistory: true
          });
          await copyTextToClipboard(res.cleanUrl, activeTab.id);
          await sendTabMessage(activeTab.id, {
            type: "CLEANLINK_TOAST_RESULT",
            result: res,
            copied: true
          });
        }
      } catch (_) {}
    });
  }

  ext.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || !message.type) return false;

    if (message.type === "CLEANLINK_GET_STATE") {
      (async () => {
        try {
          await configReady;
          const historyData = await storageGet([HISTORY_KEY]);
          const tabId = message.tabId;
          sendResponse({
            ok: true,
            state: configState,
            tabStripped:
              typeof tabId === "number" ? tabCounts.get(tabId) || 0 : 0,
            history: Array.isArray(historyData[HISTORY_KEY])
              ? historyData[HISTORY_KEY]
              : []
          });
        } catch (err) {
          sendResponse({ ok: false, error: (err && err.message) || "Failed to read state." });
        }
      })();
      return true;
    }

    if (message.type === "CLEANLINK_SET_ENABLED") {
      (async () => {
        try {
          await configReady;
          configState.enabled = Boolean(message.enabled);
          await saveConfig();
          sendResponse({ ok: true, state: configState });
        } catch (err) {
          sendResponse({ ok: false, error: (err && err.message) || "Failed to save setting." });
        }
      })();
      return true;
    }

    if (message.type === "CLEANLINK_TOGGLE_WHITELIST") {
      (async () => {
        try {
          await configReady;
          const domain = normalizeHost(message.domain);
          if (domain) {
            const idx = configState.whitelist.indexOf(domain);
            if (idx >= 0) {
              configState.whitelist.splice(idx, 1);
            } else {
              configState.whitelist.push(domain);
            }
            await saveConfig();
          }
          sendResponse({
            ok: true,
            state: configState,
            whitelisted: isWhitelisted(domain)
          });
        } catch (err) {
          sendResponse({ ok: false, error: (err && err.message) || "Failed to update whitelist." });
        }
      })();
      return true;
    }

    if (message.type === "CLEANLINK_RESOLVE_URL") {
      (async () => {
        try {
          const rawUrl = String(message.url || "").trim();
          if (!rawUrl) {
            sendResponse({ ok: false, error: "Enter a valid URL." });
            return;
          }
          const res = await resolveAndCleanUrl(rawUrl, {
            unshorten: message.unshorten !== false,
            forceResolve: Boolean(message.forceResolve),
            saveHistory: message.saveHistory !== false
          });
          if (message.showToast && sender && sender.tab && sender.tab.id >= 0) {
            await sendTabMessage(sender.tab.id, {
              type: "CLEANLINK_TOAST_RESULT",
              result: res,
              copied: false
            });
          }
          sendResponse({ ok: true, result: res, state: configState });
        } catch (err) {
          sendResponse({ ok: false, error: (err && err.message) || "Failed to resolve URL." });
        }
      })();
      return true;
    }

    if (message.type === "CLEANLINK_CLEAR_HISTORY") {
      (async () => {
        try {
          await enqueueStorageWrite(() => storageSet({ [HISTORY_KEY]: [] }));
          sendResponse({ ok: true });
        } catch (err) {
          sendResponse({ ok: false, error: (err && err.message) || "Failed to clear history." });
        }
      })();
      return true;
    }

    if (message.type === "CLEANLINK_OPEN_TAB" && message.url) {
      if (!/^https?:\/\//i.test(String(message.url))) {
        sendResponse({ ok: false, error: "Invalid URL scheme." });
        return false;
      }
      Promise.resolve(ext.tabs.create({ url: message.url })).catch(() => {});
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });

  configReady = loadConfig().catch(() => {});
  setupContextMenus();
  if (ext.runtime && ext.runtime.onInstalled) {
    ext.runtime.onInstalled.addListener(setupContextMenus);
  }
})();
