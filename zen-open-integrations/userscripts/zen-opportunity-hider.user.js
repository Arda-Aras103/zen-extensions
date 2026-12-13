// ==UserScript==
// @name         Zen Opportunity Hider (Ctrl+Shift+Click Sync)
// @namespace    https://zen.local/userscripts
// @version      1.2.0
// @description  Live-applies /hidden-opportunities.txt via native CSS :has() and lets you Ctrl+Shift+Click any card (or Alt+Shift+D on a detail page) to hide and persist it to opportunity-hider.
// @author       Zen Open Integrations
// @match        https://*.youthall.com/*
// @match        https://*.anbeankampus.co/*
// @match        https://*.coderspace.io/*
// @match        https://*.devpost.com/*
// @match        https://mentorship.lfx.linuxfoundation.org/*
// @match        https://store.epicgames.com/*
// @match        https://*.linkedin.com/*
// @match        https://*.europa.eu/*
// @grant        GM_xmlhttpRequest
// @connect      127.0.0.1
// @run-at       document-idle
// ==/UserScript==

(function () {
  "use strict";

  const HUB_BASE = "http://127.0.0.1:48921";
  const STYLE_ID = "zen-opp-live-hide-css";
  const CARD_HINT =
    'article, li, .mini-eventCard, .joblistings-jobItem, .companies-companyItem, section .grid > div, [class*="card" i], [class*="job" i], [class*="col-"], .hackathon-tile, .challenge-listing, eui-card, sedia-result-card, .ecl-card';

  const currentHost = location.hostname.toLowerCase().replace(/^www\./, "");
  const cssRules = new Set();

  function domainMatches(ruleDomain) {
    const d = ruleDomain.trim().toLowerCase();
    return currentHost === d || currentHost.endsWith("." + d);
  }

  function ublockRuleToCss(line) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("!") || !trimmed.includes("##")) return null;
    const idx = trimmed.indexOf("##");
    const domains = trimmed.slice(0, idx).split(",");
    if (!domains.some(domainMatches)) return null;

    const body = trimmed.slice(idx + 2).trim();
    if (!body || body.includes(":has-text(")) return null;

    const upIdx = body.indexOf(":upward(");
    if (upIdx !== -1 && body.endsWith(")")) {
      const rawSubject = body.slice(0, upIdx).trim();
      const ancestor = body.slice(upIdx + 8, -1).trim();
      if (!rawSubject || !ancestor || /^\d+$/.test(ancestor)) return null;
      const splitIdx = rawSubject.lastIndexOf(", a[");
      if (splitIdx !== -1) {
        const direct = rawSubject.slice(0, splitIdx).trim();
        const anchorSub = rawSubject.slice(splitIdx + 2).trim();
        return `${direct}, :is(${ancestor}):has(${anchorSub}) { display: none !important; }`;
      }
      return `:is(${ancestor}):has(${rawSubject}) { display: none !important; }`;
    }
    return `${body} { display: none !important; }`;
  }

  function renderCss() {
    let el = document.getElementById(STYLE_ID);
    if (!el) {
      el = document.createElement("style");
      el.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(el);
    }
    el.textContent = Array.from(cssRules).join("\n");
  }

  function applyRuleLines(lines) {
    let changed = false;
    for (const line of lines) {
      const css = ublockRuleToCss(line);
      if (css && !cssRules.has(css)) {
        cssRules.add(css);
        changed = true;
      }
    }
    if (changed) renderCss();
  }

  let toastTimer = null;

  function showToast(msg, { isError = false, onUndo = null } = {}) {
    if (toastTimer) clearTimeout(toastTimer);
    const existing = document.getElementById("zen-opp-mini-toast");
    if (existing) existing.remove();
    const toast = document.createElement("div");
    toast.id = "zen-opp-mini-toast";
    Object.assign(toast.style, {
      position: "fixed",
      bottom: "18px",
      right: "18px",
      zIndex: "2147483647",
      display: "flex",
      alignItems: "center",
      gap: "10px",
      padding: "8px 14px",
      borderRadius: "8px",
      background: "#1a1b26",
      color: isError ? "#f7768e" : "#c0caf5",
      border: `1px solid ${isError ? "#f7768e" : "#7aa2f7"}`,
      fontFamily: "system-ui, -apple-system, sans-serif",
      fontSize: "13px",
      fontWeight: "600",
      boxShadow: "0 6px 20px rgba(0, 0, 0, 0.45)",
    });

    const label = document.createElement("span");
    label.textContent = msg;
    toast.appendChild(label);

    if (onUndo) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "Geri Al";
      Object.assign(btn.style, {
        background: "#283457",
        color: "#7aa2f7",
        border: "1px solid #3b4261",
        borderRadius: "5px",
        padding: "2px 8px",
        fontSize: "12px",
        fontWeight: "600",
        cursor: "pointer",
      });
      btn.addEventListener("click", () => {
        toast.remove();
        onUndo();
      });
      toast.appendChild(btn);
    }

    document.body.appendChild(toast);
    toastTimer = setTimeout(() => toast.remove(), onUndo ? 5000 : 2400);
  }

  function unhideRules(rules) {
    GM_xmlhttpRequest({
      method: "POST",
      url: `${HUB_BASE}/unhide-opportunity`,
      headers: {
        "Content-Type": "application/json",
        "X-Zen-Hider": "1",
      },
      data: JSON.stringify({ rules }),
      onload: (res) => {
        if (res.status === 200) {
          for (const line of rules) {
            const css = ublockRuleToCss(line);
            if (css) cssRules.delete(css);
          }
          renderCss();
          showToast("Geri alındı ↺");
          return;
        }
        showToast(`Geri alma hatası: HTTP ${res.status}`, { isError: true });
      },
      onerror: () => showToast("opportunity-hider (127.0.0.1:48921) kapalı", { isError: true }),
    });
  }

  function fetchList() {
    GM_xmlhttpRequest({
      method: "GET",
      url: `${HUB_BASE}/hidden-opportunities.txt`,
      onload: (res) => {
        if (res.status === 200 && res.responseText) {
          applyRuleLines(res.responseText.split(/\r?\n/));
        }
      },
    });
  }

  function hideUrl(url, note) {
    GM_xmlhttpRequest({
      method: "POST",
      url: `${HUB_BASE}/hide-opportunity`,
      headers: {
        "Content-Type": "application/json",
        "X-Zen-Hider": "1",
      },
      data: JSON.stringify({ url, note: (note || "").trim().slice(0, 140) }),
      onload: (res) => {
        try {
          const data = JSON.parse(res.responseText || "{}");
          if (res.status === 200 && data.ok) {
            if (Array.isArray(data.rules)) applyRuleLines(data.rules);
            showToast(data.added ? "Gizlendi ✓" : "Zaten gizli ✓", {
              onUndo: Array.isArray(data.rules) && data.rules.length ? () => unhideRules(data.rules) : null,
            });
            return;
          }
          showToast(`Hata: ${data.error || res.status}`, { isError: true });
        } catch {
          showToast(`Hata: HTTP ${res.status}`, { isError: true });
        }
      },
      onerror: () => showToast("opportunity-hider (127.0.0.1:48921) kapalı", { isError: true }),
    });
  }

  function findLinkFromTarget(target) {
    if (!target || !target.closest) return null;
    const direct = target.closest("a[href]");
    if (direct && /^https?:\/\//i.test(direct.href)) return direct;
    const card = target.closest(CARD_HINT);
    if (card) {
      const inner = card.querySelector("a[href]");
      if (inner && /^https?:\/\//i.test(inner.href)) return inner;
    }
    return null;
  }

  document.addEventListener(
    "click",
    (e) => {
      if (!e.ctrlKey || !e.shiftKey || e.altKey || e.metaKey) return;
      const anchor = findLinkFromTarget(e.target);
      if (!anchor) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      const card = anchor.closest(CARD_HINT);
      const imgAlt = anchor.querySelector("img")?.getAttribute("alt") || "";
      const heading = card?.querySelector("h1, h2, h3, h4, h5, h6")?.textContent || "";
      const label =
        (anchor.textContent || anchor.getAttribute("title") || imgAlt || heading || "")
          .replace(/\s+/g, " ")
          .trim() || anchor.href;
      hideUrl(anchor.href, label);
    },
    true
  );

  document.addEventListener("keydown", (e) => {
    if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "d") {
      e.preventDefault();
      hideUrl(location.href, document.title);
    }
  });

  fetchList();
})();
