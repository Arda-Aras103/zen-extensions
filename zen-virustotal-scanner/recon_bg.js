(() => {
  const hasBrowser = typeof browser !== "undefined" && browser && browser.runtime;
  const ext = hasBrowser ? browser : chrome;

  const RECON_HISTORY_KEY = "recon_history";
  const MAX_HISTORY = 40;
  const MAX_HEADERS_CACHE = 100;
  const tabHeadersCache = new Map();

  function isPrivateIpv4(ip) {
    const parts = ip.split(".");
    if (parts.length !== 4) return false;
    const nums = parts.map((p) => Number(p));
    if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
    const [a, b] = nums;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }

  function isPrivateOrLocalHost(hostInput) {
    let host = String(hostInput || "").trim().toLowerCase();
    if (!host) return true;
    if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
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
      if (bare === "::" || bare === "::1" || bare === "0:0:0:0:0:0:0:1") return true;
      if (bare.startsWith("::ffff:")) return isPrivateIpv4(bare.slice(7));
      const firstHextet = bare.split(":")[0];
      if (/^fe[89ab][0-9a-f]?$/i.test(firstHextet)) return true;
      if (/^f[cd][0-9a-f]{2}$/i.test(firstHextet)) return true;
      return false;
    }

    if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host)) return isPrivateIpv4(host);
    if (!host.includes(".")) return true;
    return false;
  }

  function storageGet(keys) {
    if (hasBrowser) return browser.storage.local.get(keys);
    return new Promise((resolve) => chrome.storage.local.get(keys, (res) => resolve(res || {})));
  }

  function storageSet(obj) {
    if (hasBrowser) return browser.storage.local.set(obj);
    return new Promise((resolve) => chrome.storage.local.set(obj, () => resolve()));
  }

  function tabsCreate(createProperties) {
    if (hasBrowser) return browser.tabs.create(createProperties);
    return new Promise((resolve) => chrome.tabs.create(createProperties, (tab) => resolve(tab)));
  }

  function refangInput(raw) {
    if (!raw || typeof raw !== "string") return "";
    return raw
      .trim()
      .replace(/^hxxps:\/\//i, "https://")
      .replace(/^hxxp:\/\//i, "http://")
      .replace(/\[\.\]/g, ".")
      .replace(/\(\.\)/g, ".")
      .replace(/\[:\]/g, ":");
  }

  function parseTarget(rawInput) {
    const cleaned = refangInput(rawInput);
    if (!cleaned) return { valid: false, error: "Empty target." };

    const ipv4Regex = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
    if (ipv4Regex.test(cleaned)) {
      return { valid: true, type: "ip", ip: cleaned, domain: null, url: `http://${cleaned}/`, displayTarget: cleaned };
    }

    let urlObj = null;
    try {
      urlObj = new URL(/^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`);
    } catch {
      return { valid: false, error: "Enter a valid domain, IPv4 address, or URL." };
    }

    const host = urlObj.hostname.toLowerCase();
    if (ipv4Regex.test(host)) {
      return { valid: true, type: "ip", ip: host, domain: null, url: urlObj.href, displayTarget: host };
    }

    if (
      host !== "localhost" &&
      !/^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$/.test(host)
    ) {
      return { valid: false, error: "Enter a valid domain name or IPv4 address." };
    }

    return { valid: true, type: "domain", ip: null, domain: host, url: urlObj.href, displayTarget: host };
  }

  function gradeSecurityHeaders(headerMap, isHttps = true) {
    const get = (name) => headerMap[name.toLowerCase()] || null;
    const hsts = get("strict-transport-security");
    const csp = get("content-security-policy");
    const xfo = get("x-frame-options");
    const xcto = get("x-content-type-options");
    const referrer = get("referrer-policy");
    const permissions = get("permissions-policy") || get("feature-policy");
    const coop = get("cross-origin-opener-policy");

    let score = 0;
    const checks = [];

    if (hsts) {
      score += 25;
      checks.push({ name: "Strict-Transport-Security", present: true, value: hsts, points: 25 });
    } else {
      checks.push({
        name: "Strict-Transport-Security",
        present: false,
        value: isHttps ? "Missing (MITM / downgrade risk)" : "HTTP connection (no HTTPS)",
        points: 0
      });
    }

    if (csp) {
      const hasUnsafe = /unsafe-inline|unsafe-eval/i.test(csp);
      const pts = hasUnsafe ? 20 : 30;
      score += pts;
      checks.push({
        name: "Content-Security-Policy",
        present: true,
        value: hasUnsafe ? "Present (contains unsafe directives)" : "Strong CSP active",
        raw: csp,
        points: pts
      });
    } else {
      checks.push({ name: "Content-Security-Policy", present: false, value: "Missing (no XSS protection layer)", points: 0 });
    }

    const hasFrameAncestors = csp && /frame-ancestors/i.test(csp);
    if (xfo || hasFrameAncestors) {
      score += 15;
      checks.push({ name: "X-Frame-Options", present: true, value: xfo || "Protected via CSP frame-ancestors", points: 15 });
    } else {
      checks.push({ name: "X-Frame-Options", present: false, value: "Missing (clickjacking risk)", points: 0 });
    }

    if (xcto && /nosniff/i.test(xcto)) {
      score += 15;
      checks.push({ name: "X-Content-Type-Options", present: true, value: xcto, points: 15 });
    } else {
      checks.push({ name: "X-Content-Type-Options", present: false, value: "Missing (MIME sniffing risk)", points: 0 });
    }

    if (referrer) {
      score += 10;
      checks.push({ name: "Referrer-Policy", present: true, value: referrer, points: 10 });
    } else {
      checks.push({ name: "Referrer-Policy", present: false, value: "Missing", points: 0 });
    }

    if (permissions || coop) {
      score += 5;
      checks.push({ name: "Permissions-Policy", present: true, value: permissions || coop, points: 5 });
    } else {
      checks.push({ name: "Permissions-Policy", present: false, value: "Missing", points: 0 });
    }

    let grade = "F";
    if (score >= 95) grade = "A+";
    else if (score >= 80) grade = "A";
    else if (score >= 65) grade = "B";
    else if (score >= 50) grade = "C";
    else if (score >= 30) grade = "D";

    const fingerprints = {};
    for (const key of ["server", "x-powered-by", "cf-ray", "via", "x-cache", "x-vercel-id", "x-amz-cf-id"]) {
      if (headerMap[key]) fingerprints[key] = headerMap[key];
    }

    return { score, grade, checks, fingerprints };
  }

  // Passively cache main_frame response headers for instant Recon Headers audit
  if (ext.webRequest && ext.webRequest.onHeadersReceived) {
    try {
      ext.webRequest.onHeadersReceived.addListener(
        (details) => {
          if (details.type !== "main_frame" || details.tabId < 0) return;
          const map = {};
          if (Array.isArray(details.responseHeaders)) {
            for (const h of details.responseHeaders) {
              if (h && h.name && typeof h.value === "string") {
                map[h.name.toLowerCase()] = h.value;
              }
            }
          }
          const isHttps = details.url.startsWith("https://");
          const evaluation = gradeSecurityHeaders(map, isHttps);
          if (tabHeadersCache.has(details.tabId)) {
            tabHeadersCache.delete(details.tabId);
          } else if (tabHeadersCache.size >= MAX_HEADERS_CACHE) {
            const oldestKey = tabHeadersCache.keys().next().value;
            if (oldestKey !== undefined) tabHeadersCache.delete(oldestKey);
          }
          tabHeadersCache.set(details.tabId, {
            url: details.url,
            statusCode: details.statusCode,
            ip: details.ip || null,
            headerMap: map,
            evaluation,
            capturedAt: Date.now()
          });
        },
        { urls: ["<all_urls>"], types: ["main_frame"] },
        ["responseHeaders"]
      );
    } catch {}
  }

  if (ext.tabs && ext.tabs.onRemoved) {
    ext.tabs.onRemoved.addListener((tabId) => {
      tabHeadersCache.delete(tabId);
    });
  }

  async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 6500) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { credentials: "omit", ...options, signal: controller.signal });
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function resolveDnsOverHttps(domain) {
    const DNS_TYPE_CODES = { A: 1, NS: 2, CNAME: 5, MX: 15, TXT: 16, AAAA: 28 };
    const recordTypes = ["A", "AAAA", "MX", "NS", "TXT"];
    const results = { A: [], AAAA: [], MX: [], NS: [], TXT: [] };

    await Promise.all(
      recordTypes.map(async (type) => {
        try {
          const data = await fetchJsonWithTimeout(
            `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=${type}`,
            { headers: { Accept: "application/dns-json" } },
            4500
          );
          const expectedCode = DNS_TYPE_CODES[type];
          if (data && Array.isArray(data.Answer)) {
            results[type] = data.Answer.filter(
              (ans) => ans && ans.data && (!expectedCode || ans.type === expectedCode)
            ).map((ans) => String(ans.data).replace(/^"|"$/g, ""));
          }
        } catch {}
      })
    );

    results.NS = results.NS.map((s) => s.replace(/\.$/, ""));
    results.MX = results.MX.map((s) => s.replace(/\.$/, ""));
    return results;
  }

  async function queryShodanInternetDb(ip) {
    if (!ip) return null;
    try {
      const data = await fetchJsonWithTimeout(`https://internetdb.shodan.io/${encodeURIComponent(ip)}`, {}, 5500);
      return {
        ip: data.ip || ip,
        ports: Array.isArray(data.ports) ? data.ports : [],
        vulns: Array.isArray(data.vulns) ? data.vulns : [],
        cpes: Array.isArray(data.cpes) ? data.cpes : [],
        hostnames: Array.isArray(data.hostnames) ? data.hostnames : [],
        tags: Array.isArray(data.tags) ? data.tags : []
      };
    } catch (err) {
      if (err && err.status === 404) {
        return { ip, ports: [], vulns: [], cpes: [], hostnames: [], tags: ["no-shodan-record"] };
      }
      return null;
    }
  }

  async function queryIpWhois(ip) {
    if (!ip) return null;
    try {
      const data = await fetchJsonWithTimeout(`https://ipwho.is/${encodeURIComponent(ip)}`, {}, 5000);
      if (data && data.success !== false) {
        return {
          ip: data.ip || ip,
          country: data.country || null,
          countryCode: data.country_code || null,
          city: data.city || null,
          asn: data.connection && data.connection.asn ? `AS${data.connection.asn}` : null,
          org: (data.connection && (data.connection.org || data.connection.isp)) || data.isp || null,
          isp: (data.connection && data.connection.isp) || null,
          domain: (data.connection && data.connection.domain) || null
        };
      }
    } catch {}
    return null;
  }

  async function fetchActiveHeadersFallback(urlStr) {
    if (!urlStr) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(urlStr, {
        method: "HEAD",
        redirect: "follow",
        credentials: "omit",
        signal: controller.signal
      });
      const map = {};
      res.headers.forEach((val, key) => {
        map[key.toLowerCase()] = val;
      });
      const isHttps = res.url ? res.url.startsWith("https://") : urlStr.startsWith("https://");
      return {
        url: res.url || urlStr,
        statusCode: res.status,
        headerMap: map,
        evaluation: gradeSecurityHeaders(map, isHttps)
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchCrtShSubdomains(domain) {
    if (!domain) return [];
    const rootDomain = domain.replace(/^www\./i, "").toLowerCase();
    try {
      const data = await fetchJsonWithTimeout(
        `https://crt.sh/?q=${encodeURIComponent(`%.${rootDomain}`)}&output=json`,
        {},
        8000
      );
      if (!Array.isArray(data)) return [];
      const set = new Set();
      for (const row of data) {
        const names = String(row.name_value || "").split("\n");
        for (const n of names) {
          const clean = n.trim().toLowerCase().replace(/^\*\./, "");
          if (clean && (clean === rootDomain || clean.endsWith("." + rootDomain)) && !clean.includes(" ")) {
            set.add(clean);
          }
        }
        if (set.size >= 80) break;
      }
      return Array.from(set).sort();
    } catch {
      return [];
    }
  }

  let historyWriteQueue = Promise.resolve();

  function saveReconHistory(entry) {
    if (!entry || !entry.displayTarget) return Promise.resolve();
    const next = historyWriteQueue.then(async () => {
      const store = await storageGet([RECON_HISTORY_KEY]);
      const list = Array.isArray(store[RECON_HISTORY_KEY]) ? store[RECON_HISTORY_KEY] : [];
      const filtered = list.filter((item) => item.displayTarget !== entry.displayTarget);
      filtered.unshift(entry);
      if (filtered.length > MAX_HISTORY) filtered.length = MAX_HISTORY;
      await storageSet({ [RECON_HISTORY_KEY]: filtered });
    });
    historyWriteQueue = next.catch(() => {});
    return next;
  }

  async function performFullRecon(rawInput, options = {}) {
    const { tabId = null, includeSubdomains = false, auto = false } = options;
    const parsed = parseTarget(rawInput);
    if (!parsed.valid) throw new Error(parsed.error);

    const isPrivateTarget = isPrivateOrLocalHost(parsed.ip || parsed.domain);
    const skipExternal = Boolean(auto && isPrivateTarget);

    let headerData = null;
    if (tabId && tabHeadersCache.has(tabId)) {
      const cached = tabHeadersCache.get(tabId);
      try {
        const cachedHost = new URL(cached.url).hostname.toLowerCase();
        if (cachedHost === parsed.domain || cachedHost === parsed.ip) headerData = cached;
      } catch {}
    }

    const [dnsRecords, fallbackHeaders] = await Promise.all([
      !skipExternal && parsed.domain ? resolveDnsOverHttps(parsed.domain) : Promise.resolve(null),
      !headerData ? fetchActiveHeadersFallback(parsed.url) : Promise.resolve(null)
    ]);

    if (!headerData && fallbackHeaders) headerData = fallbackHeaders;

    let primaryIp = parsed.ip;
    if (!primaryIp && headerData && headerData.ip && /^(?:\d+\.){3}\d+$/.test(headerData.ip)) {
      primaryIp = headerData.ip;
    }
    if (!primaryIp && dnsRecords && Array.isArray(dnsRecords.A) && dnsRecords.A.length > 0) {
      primaryIp = dnsRecords.A.find((ip) => /^(?:\d+\.){3}\d+$/.test(ip)) || null;
    }

    const skipIpExternal = Boolean(auto && (isPrivateTarget || isPrivateOrLocalHost(primaryIp)));

    const [shodan, ipInfo, subdomains] = await Promise.all([
      !skipIpExternal && primaryIp ? queryShodanInternetDb(primaryIp) : Promise.resolve(null),
      !skipIpExternal && primaryIp ? queryIpWhois(primaryIp) : Promise.resolve(null),
      !skipExternal && includeSubdomains && parsed.domain
        ? fetchCrtShSubdomains(parsed.domain)
        : Promise.resolve(null)
    ]);

    const result = {
      displayTarget: parsed.displayTarget,
      targetType: parsed.type,
      domain: parsed.domain,
      ip: primaryIp || null,
      url: parsed.url,
      dns: dnsRecords,
      shodan: shodan || { ip: primaryIp, ports: [], vulns: [], cpes: [], hostnames: [], tags: [] },
      ipInfo: ipInfo || {},
      headers: headerData ? headerData.evaluation : null,
      statusCode: headerData ? headerData.statusCode : null,
      subdomains: subdomains || [],
      skippedExternal: skipExternal || skipIpExternal,
      scannedAt: Date.now()
    };

    await saveReconHistory(result);
    return result;
  }

  ext.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || !message.type) return false;

    if (message.type === "RECON_RUN") {
      performFullRecon(message.query, {
        tabId: message.tabId || (sender && sender.tab && sender.tab.id) || null,
        includeSubdomains: Boolean(message.includeSubdomains),
        auto: Boolean(message.auto)
      })
        .then((result) => sendResponse({ ok: true, result }))
        .catch((err) => sendResponse({ ok: false, error: err.message || "Query error" }));
      return true;
    }

    if (message.type === "RECON_SUBDOMAINS") {
      fetchCrtShSubdomains(message.domain)
        .then((subdomains) => sendResponse({ ok: true, subdomains }))
        .catch((err) => sendResponse({ ok: false, error: err.message || "crt.sh query failed" }));
      return true;
    }

    if (message.type === "RECON_OPEN_TAB" && message.url) {
      if (!/^https?:\/\//i.test(String(message.url))) {
        sendResponse({ ok: false, error: "Invalid URL scheme." });
        return false;
      }
      Promise.resolve(tabsCreate({ url: message.url })).catch(() => {});
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });
})();
