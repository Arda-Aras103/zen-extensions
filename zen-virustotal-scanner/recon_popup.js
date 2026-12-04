(() => {
  const hasBrowser = typeof browser !== "undefined" && browser && browser.runtime;

  let currentResult = null;
  let activeTabId = null;
  let activeTabUrl = null;

  const modeButtons = document.querySelectorAll(".mode-btn");
  const modeVt = document.getElementById("mode-vt");
  const modeRecon = document.getElementById("mode-recon");

  const gradeBadge = document.getElementById("recon-grade-badge");
  const copyJsonBtn = document.getElementById("recon-copy-json-btn");
  const scanTabBtn = document.getElementById("recon-scan-tab-btn");
  const queryInput = document.getElementById("recon-query-input");
  const queryBtn = document.getElementById("recon-query-btn");
  const statusBox = document.getElementById("recon-status-box");

  const targetIpPill = document.getElementById("recon-target-ip-pill");
  const valTarget = document.getElementById("recon-val-target");
  const valOrg = document.getElementById("recon-val-org");
  const valAsn = document.getElementById("recon-val-asn");
  const valHostnames = document.getElementById("recon-val-hostnames");

  const portsCount = document.getElementById("recon-ports-count");
  const portsContainer = document.getElementById("recon-ports-container");
  const vulnsCount = document.getElementById("recon-vulns-count");
  const vulnsContainer = document.getElementById("recon-vulns-container");
  const cpesContainer = document.getElementById("recon-cpes-container");

  const openShodanBtn = document.getElementById("recon-open-shodan-btn");
  const openCensysBtn = document.getElementById("recon-open-censys-btn");
  const openBgpBtn = document.getElementById("recon-open-bgp-btn");

  const hdrScorePill = document.getElementById("recon-hdr-score-pill");
  const headersList = document.getElementById("recon-headers-list");
  const fingerprintsList = document.getElementById("recon-fingerprints-list");

  const dnsList = document.getElementById("recon-dns-list");
  const fetchSubsBtn = document.getElementById("recon-fetch-subs-btn");
  const subsContainer = document.getElementById("recon-subs-container");

  function sendMessage(msg) {
    if (hasBrowser) {
      try {
        return browser.runtime.sendMessage(msg).catch(() => null);
      } catch {
        return Promise.resolve(null);
      }
    }
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          if (chrome.runtime.lastError) resolve(null);
          else resolve(res);
        });
      } catch {
        resolve(null);
      }
    });
  }

  function tabsQuery(queryInfo) {
    if (hasBrowser) return browser.tabs.query(queryInfo).catch(() => []);
    return new Promise((resolve) => {
      try {
        chrome.tabs.query(queryInfo, (tabs) => {
          if (chrome.runtime.lastError) resolve([]);
          else resolve(tabs || []);
        });
      } catch {
        resolve([]);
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

  function setStatus(text, isError = false) {
    if (!text) {
      statusBox.classList.add("hidden");
      return;
    }
    statusBox.textContent = text;
    statusBox.style.color = isError ? "#f7768e" : "#a9b1d6";
    statusBox.classList.remove("hidden");
  }

  // Top-level mode switch (VirusTotal <-> Recon)
  modeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      modeButtons.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const mode = btn.dataset.mode;
      if (mode === "recon") {
        modeVt.classList.add("hidden");
        modeRecon.classList.remove("hidden");
      } else {
        modeRecon.classList.add("hidden");
        modeVt.classList.remove("hidden");
      }
    });
  });

  // Recon sub-tabs
  document.querySelectorAll(".recon-tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".recon-tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".recon-tab-pane").forEach((p) => p.classList.add("hidden"));
      btn.classList.add("active");
      const pane = document.getElementById(btn.dataset.tab);
      if (pane) pane.classList.remove("hidden");
    });
  });

  function renderRecon(res) {
    currentResult = res;
    setStatus(null);

    const grade = (res.headers && res.headers.grade) || "?";
    const vulns = (res.shodan && res.shodan.vulns) || [];
    const ports = (res.shodan && res.shodan.ports) || [];
    const cpes = (res.shodan && res.shodan.cpes) || [];
    const hostnames = (res.shodan && res.shodan.hostnames) || [];

    gradeBadge.textContent = vulns.length > 0 ? `${vulns.length} CVE!` : `Grade: ${grade}`;
    gradeBadge.className = "status-badge";
    if (vulns.length > 0 || grade === "D" || grade === "F") {
      gradeBadge.classList.add("bad");
    } else if (grade === "C") {
      gradeBadge.classList.add("warn");
    } else if (grade === "A+" || grade === "A" || grade === "B") {
      gradeBadge.classList.add("good");
    }

    targetIpPill.textContent = res.ip || "No IP";
    valTarget.textContent = res.displayTarget || "-";
    valOrg.textContent = (res.ipInfo && (res.ipInfo.org || res.ipInfo.isp)) || "-";
    const asnStr = [
      res.ipInfo && res.ipInfo.asn,
      res.ipInfo && res.ipInfo.countryCode,
      res.ipInfo && res.ipInfo.city
    ]
      .filter(Boolean)
      .join(" • ");
    valAsn.textContent = asnStr || "-";
    valHostnames.textContent = hostnames.length > 0 ? hostnames.join(", ") : "-";

    portsCount.textContent = String(ports.length);
    portsContainer.innerHTML =
      ports.length > 0
        ? ports.map((p) => `<span class="chip port">${escapeHtml(p)}</span>`).join("")
        : `<span class="muted">No open ports listed in Shodan</span>`;

    vulnsCount.textContent = String(vulns.length);
    if (vulns.length > 0) {
      vulnsContainer.innerHTML = vulns
        .map(
          (v) =>
            `<span class="chip cve" data-cve="${escapeHtml(v)}" title="Open NVD details">${escapeHtml(v)}</span>`
        )
        .join("");
      vulnsContainer.querySelectorAll(".chip.cve").forEach((el) => {
        el.addEventListener("click", () => {
          const cve = el.getAttribute("data-cve");
          if (cve) {
            sendMessage({
              type: "RECON_OPEN_TAB",
              url: `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(cve)}`
            });
          }
        });
      });
    } else {
      vulnsContainer.innerHTML = `<span class="muted">No known CVEs</span>`;
    }

    cpesContainer.innerHTML =
      cpes.length > 0
        ? cpes.map((c) => `<span class="chip">${escapeHtml(c.replace(/^cpe:\/[a-z]:/i, ""))}</span>`).join("")
        : `<span class="muted">-</span>`;

    if (res.headers && Array.isArray(res.headers.checks)) {
      hdrScorePill.textContent = `${res.headers.grade} (${res.headers.score}/100)`;
      headersList.innerHTML = res.headers.checks
        .map(
          (c) => `
          <div class="hdr-item">
            <span class="hdr-name">${c.present ? "✅" : "❌"} ${escapeHtml(c.name)}</span>
            <span class="hdr-val ${c.present ? "ok" : "miss"}" title="${escapeHtml(c.raw || c.value)}">${escapeHtml(c.value)}</span>
          </div>`
        )
        .join("");

      const fpEntries = Object.entries(res.headers.fingerprints || {});
      fingerprintsList.innerHTML =
        fpEntries.length > 0
          ? fpEntries
              .map(
                ([k, v]) =>
                  `<div class="kv-row"><span class="k">${escapeHtml(k)}:</span><span class="v">${escapeHtml(v)}</span></div>`
              )
              .join("")
          : `<span class="muted">Server signature hidden.</span>`;
    } else {
      hdrScorePill.textContent = "- / 100";
      headersList.innerHTML = `<span class="muted">Could not retrieve HTTP headers for this target.</span>`;
      fingerprintsList.innerHTML = `<span class="muted">-</span>`;
    }

    if (res.dns) {
      const types = ["A", "AAAA", "MX", "NS", "TXT"];
      const groups = types
        .filter((t) => Array.isArray(res.dns[t]) && res.dns[t].length > 0)
        .map(
          (t) => `
          <div class="dns-group">
            <span class="dns-type">${t}</span>
            <span class="dns-vals">${escapeHtml(res.dns[t].join(", "))}</span>
          </div>`
        );
      dnsList.innerHTML = groups.length > 0 ? groups.join("") : `<span class="muted">No DNS records found.</span>`;
    } else {
      dnsList.innerHTML = `<span class="muted">DNS lookup is skipped for IP queries.</span>`;
    }

    subsContainer.innerHTML = `<span class="muted">${
      res.domain
        ? `Click "Fetch Subdomains" to retrieve subdomains for ${escapeHtml(res.domain)}.`
        : "Query a domain name to discover subdomains."
    }</span>`;
  }

  async function runQuery(rawTarget, tabId = null) {
    if (!rawTarget || !rawTarget.trim()) return;
    queryInput.value = rawTarget.trim();
    queryBtn.disabled = true;
    scanTabBtn.disabled = true;
    queryBtn.textContent = "Scanning...";
    setStatus("Querying Shodan InternetDB, Cloudflare DoH, and Security Headers...");
    try {
      const response = await sendMessage({
        type: "RECON_RUN",
        query: rawTarget.trim(),
        tabId
      });
      if (response && response.ok && response.result) {
        renderRecon(response.result);
        if (response.result.skippedExternal) {
          setStatus("External API queries skipped for local/private target.");
        }
      } else {
        setStatus((response && response.error) || "Recon query failed.", true);
      }
    } catch (err) {
      setStatus((err && err.message) || "Recon query failed.", true);
    } finally {
      queryBtn.disabled = false;
      scanTabBtn.disabled = false;
      queryBtn.textContent = "Analyze";
    }
  }

  queryBtn.addEventListener("click", () => runQuery(queryInput.value));
  queryInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") runQuery(queryInput.value);
  });

  scanTabBtn.addEventListener("click", () => {
    if (activeTabUrl) runQuery(activeTabUrl, activeTabId);
  });

  copyJsonBtn.addEventListener("click", async () => {
    if (!currentResult) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(currentResult, null, 2));
      const orig = copyJsonBtn.textContent;
      copyJsonBtn.textContent = "✓ Copied";
      setTimeout(() => {
        copyJsonBtn.textContent = orig;
      }, 1500);
    } catch {}
  });

  openShodanBtn.addEventListener("click", () => {
    if (!currentResult) return;
    const q = currentResult.ip
      ? `https://www.shodan.io/host/${encodeURIComponent(currentResult.ip)}`
      : `https://www.shodan.io/search?query=${encodeURIComponent(currentResult.displayTarget)}`;
    sendMessage({ type: "RECON_OPEN_TAB", url: q });
  });

  openCensysBtn.addEventListener("click", () => {
    if (!currentResult) return;
    const q = currentResult.ip || currentResult.displayTarget;
    sendMessage({
      type: "RECON_OPEN_TAB",
      url: `https://search.censys.io/search?resource=hosts&q=${encodeURIComponent(q)}`
    });
  });

  openBgpBtn.addEventListener("click", () => {
    if (!currentResult) return;
    const q = currentResult.ip
      ? `https://bgp.he.net/ip/${encodeURIComponent(currentResult.ip)}`
      : `https://bgp.he.net/dns/${encodeURIComponent(currentResult.displayTarget)}`;
    sendMessage({ type: "RECON_OPEN_TAB", url: q });
  });

  fetchSubsBtn.addEventListener("click", async () => {
    if (!currentResult || !currentResult.domain) return;
    fetchSubsBtn.disabled = true;
    fetchSubsBtn.textContent = "Fetching...";
    subsContainer.innerHTML = `<span class="muted">Querying crt.sh certificate logs...</span>`;
    try {
      const res = await sendMessage({
        type: "RECON_SUBDOMAINS",
        domain: currentResult.domain
      });
      if (res && res.ok && Array.isArray(res.subdomains) && res.subdomains.length > 0) {
        subsContainer.innerHTML = res.subdomains
          .map((sub) => `<div class="sub-item"><span>${escapeHtml(sub)}</span></div>`)
          .join("");
      } else {
        subsContainer.innerHTML = `<span class="muted">No subdomains found or crt.sh did not respond.</span>`;
      }
    } catch {
      subsContainer.innerHTML = `<span class="muted">Error while querying crt.sh.</span>`;
    } finally {
      fetchSubsBtn.disabled = false;
      fetchSubsBtn.textContent = "Fetch Subdomains";
    }
  });

  // Pre-fill active tab URL without sending external requests automatically
  (async () => {
    try {
      const tabs = await tabsQuery({ active: true, currentWindow: true });
      const tab = tabs && tabs[0];
      if (tab && tab.url && /^https?:\/\//i.test(tab.url)) {
        activeTabId = tab.id;
        activeTabUrl = tab.url;
        queryInput.value = tab.url;
        setStatus("Active tab ready. Click 'Analyze' or '⚡ Active Tab' (no API key needed).");
      } else {
        setStatus("Enter a domain or IPv4 address to analyze.");
      }
    } catch {
      setStatus("Enter a domain or IPv4 address to analyze.");
    }
  })();
})();
