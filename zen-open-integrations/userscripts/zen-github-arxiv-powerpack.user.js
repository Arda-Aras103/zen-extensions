// ==UserScript==
// @name         Zen GitHub & arXiv PowerPack
// @namespace    https://zen.local/userscripts
// @version      1.0.0
// @description  Adds DeepWiki, GitIngest, GitHub1s, and Raw/Download buttons to GitHub repos; adds [YYYY.NNNNN] Title.pdf named PDF download and BibTeX copy buttons to arXiv papers.
// @author       Zen Open Integrations
// @match        https://github.com/*/*
// @match        https://arxiv.org/abs/*
// @match        https://arxiv.org/pdf/*
// @grant        GM_setClipboard
// @run-at       document-idle
// ==/UserScript==

(function () {
  "use strict";

  const STYLE_ID = "zen-gh-arxiv-powerpack-style";

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const mountTarget = document.head || document.documentElement;
    if (!mountTarget) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .zen-powerpack-bar {
        display: inline-flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
        margin: 6px 0;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
      }
      .zen-powerpack-bar.zen-arxiv-floating {
        position: fixed;
        top: 42px;
        right: 16px;
        z-index: 2147483647;
        margin: 0;
        padding: 6px 10px;
        background: rgba(22, 22, 30, 0.92);
        border: 1px solid #3b4261;
        border-radius: 8px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      }
      .zen-pp-btn {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 4px 10px;
        font-size: 12px;
        font-weight: 600;
        line-height: 18px;
        color: #c0caf5 !important;
        background: #24283b;
        border: 1px solid #2f3549;
        border-radius: 6px;
        text-decoration: none !important;
        cursor: pointer;
        transition: all 0.15s ease;
      }
      .zen-pp-btn:hover {
        background: #283457;
        border-color: #7aa2f7;
        color: #7aa2f7 !important;
      }
      .zen-pp-btn.accent {
        border-color: rgba(158, 206, 106, 0.45);
      }
      .zen-pp-btn.accent:hover {
        border-color: #9ece6a;
        color: #9ece6a !important;
      }
    `;
    mountTarget.appendChild(style);
  }

  function parseGitHubRepo() {
    const parts = location.pathname.split("/").filter(Boolean);
    if (parts.length < 2) return null;
    const reserved = new Set([
      "settings",
      "orgs",
      "organizations",
      "explore",
      "topics",
      "trending",
      "collections",
      "events",
      "sponsors",
      "notifications",
      "login",
      "search",
      "marketplace"
    ]);
    if (reserved.has(parts[0])) return null;
    return {
      owner: parts[0],
      repo: parts[1].replace(/\.git$/, ""),
      type: parts[2] || "root",
      rest: parts.slice(2).join("/")
    };
  }

  function enhanceGitHub() {
    const info = parseGitHubRepo();
    const existing = document.getElementById("zen-gh-powerpack");
    if (!info) {
      if (existing) existing.remove();
      return;
    }

    const navKey = `${info.owner}/${info.repo}/${info.type}/${info.rest}`;
    if (existing) {
      if (existing.dataset.zenKey === navKey) return;
      existing.remove();
    }

    const anchor =
      document.querySelector("#repository-container-header .d-flex.flex-wrap") ||
      document.querySelector("#repository-container-header") ||
      document.querySelector("main h1");

    if (!anchor) return;
    injectStyles();

    const bar = document.createElement("div");
    bar.id = "zen-gh-powerpack";
    bar.className = "zen-powerpack-bar";
    bar.dataset.zenKey = navKey;

    const links = [
      {
        label: "🧠 DeepWiki",
        href: `https://deepwiki.com/${info.owner}/${info.repo}`,
        title: "Inspect repo architecture on DeepWiki"
      },
      {
        label: "📦 GitIngest",
        href: `https://gitingest.com/${info.owner}/${info.repo}`,
        title: "Generate LLM-friendly repo digest with GitIngest"
      },
      {
        label: "💻 GitHub1s",
        href: `https://github1s.com/${info.owner}/${info.repo}${info.rest ? "/" + info.rest : ""}`,
        title: "Open in VS Code Web (GitHub1s)"
      }
    ];

    if (info.type === "blob") {
      const rawUrl = `https://raw.githubusercontent.com/${info.owner}/${info.repo}/${info.rest.replace(/^blob\//, "")}`;
      links.push({
        label: "⬇️ Raw / Download File",
        href: rawUrl,
        title: "Open / download this file directly as Raw",
        accent: true
      });
    }

    for (const item of links) {
      const a = document.createElement("a");
      a.className = "zen-pp-btn" + (item.accent ? " accent" : "");
      a.href = item.href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = item.label;
      a.title = item.title;
      bar.appendChild(a);
    }

    anchor.appendChild(bar);
  }

  function sanitizeFilename(str) {
    return str
      .replace(/[\\/:*?"<>|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 140);
  }

  function parseArxivIdFromPath(pathname) {
    const m = String(pathname || "").match(
      /^\/(?:abs|pdf)\/((?:[0-9]{4}\.[0-9]{4,5}|[a-z-]+(?:\.[a-z-]+)?\/[0-9]{7})(?:v\d+)?)(?:\.pdf)?(?:\/.*)?$/i
    );
    return m ? m[1] : null;
  }

  function buildArxivMetadata(arxivId, doc) {
    const rawTitleEl = doc.querySelector("h1.title");
    const rawTitle = rawTitleEl
      ? rawTitleEl.textContent.replace(/^Title:\s*/i, "").trim()
      : (doc.title || arxivId).replace(/\[.*?\]\s*/, "").trim() || arxivId;

    const authors = Array.from(doc.querySelectorAll(".authors a")).map((a) => a.textContent.trim());
    const yearMatch = arxivId.match(/^(?:[a-z-]+(?:\.[a-z-]+)?\/)?(\d{2})(\d{2})/i);
    let year = new Date().getFullYear().toString();
    if (yearMatch) {
      const yy = parseInt(yearMatch[1], 10);
      year = String(yy >= 91 ? 1900 + yy : 2000 + yy);
    }
    const firstAuthorLast = authors.length > 0 ? authors[0].split(/\s+/).pop().toLowerCase().replace(/[^a-z0-9]/g, "") : "author";
    const firstWord = (rawTitle.split(/\s+/)[0] || "paper").toLowerCase().replace(/[^a-z0-9]/g, "");

    const bibtex = `@article{${firstAuthorLast}${year}${firstWord},
  title={${rawTitle}},
  author={${authors.join(" and ")}},
  journal={arXiv preprint arXiv:${arxivId}},
  year={${year}},
  url={https://arxiv.org/abs/${arxivId}}
}`;

    return {
      arxivId,
      title: rawTitle,
      absUrl: `https://arxiv.org/abs/${arxivId}`,
      pdfUrl: `https://arxiv.org/pdf/${arxivId}.pdf`,
      fileName: `[${arxivId.replace("/", "_")}] ${sanitizeFilename(rawTitle)}.pdf`,
      bibtex
    };
  }

  let arxivEnhancing = false;

  async function enhanceArxiv() {
    const isAbs = location.pathname.startsWith("/abs/");
    const isPdf = location.pathname.startsWith("/pdf/");
    if (!isAbs && !isPdf) return;
    if (document.getElementById("zen-arxiv-powerpack") || arxivEnhancing) return;

    const arxivId = parseArxivIdFromPath(location.pathname);
    if (!arxivId) return;

    const target = isAbs
      ? document.querySelector(".extra-services .full-text") || document.querySelector("h1.title")
      : document.body || document.documentElement;
    if (!target) return;

    arxivEnhancing = true;
    try {
      injectStyles();
      let metaDoc = document;
      if (isPdf) {
        try {
          const resp = await fetch(`https://arxiv.org/abs/${arxivId}`, { credentials: "omit" });
          if (resp.ok) {
            const html = await resp.text();
            metaDoc = new DOMParser().parseFromString(html, "text/html");
          }
        } catch (_) {}
      }

      if (document.getElementById("zen-arxiv-powerpack")) return;
      const meta = buildArxivMetadata(arxivId, metaDoc);
      const bar = document.createElement("div");
      bar.id = "zen-arxiv-powerpack";
      bar.className = "zen-powerpack-bar" + (isPdf ? " zen-arxiv-floating" : "");

      const pdfBtn = document.createElement("a");
      pdfBtn.className = "zen-pp-btn accent";
      pdfBtn.href = meta.pdfUrl;
      pdfBtn.setAttribute("download", meta.fileName);
      pdfBtn.textContent = `📥 Download Named PDF (${meta.arxivId})`;
      pdfBtn.title = meta.fileName;
      pdfBtn.addEventListener("click", async (e) => {
        e.preventDefault();
        pdfBtn.textContent = "⏳ Downloading PDF...";
        try {
          const resp = await fetch(meta.pdfUrl);
          if (!resp.ok) {
            throw new Error(`HTTP ${resp.status}`);
          }
          const blob = await resp.blob();
          const blobUrl = URL.createObjectURL(blob);
          const tempLink = document.createElement("a");
          tempLink.href = blobUrl;
          tempLink.download = meta.fileName;
          document.body.appendChild(tempLink);
          tempLink.click();
          tempLink.remove();
          setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
          pdfBtn.textContent = `✅ Downloaded: [${meta.arxivId}]`;
        } catch (_) {
          window.open(meta.pdfUrl, "_blank");
          pdfBtn.textContent = `📥 Download Named PDF (${meta.arxivId})`;
        }
      });

      const bibBtn = document.createElement("button");
      bibBtn.type = "button";
      bibBtn.className = "zen-pp-btn";
      bibBtn.textContent = "📋 Copy BibTeX";
      bibBtn.addEventListener("click", async () => {
        try {
          if (typeof GM_setClipboard === "function") {
            GM_setClipboard(meta.bibtex, "text");
          } else {
            await navigator.clipboard.writeText(meta.bibtex);
          }
          bibBtn.textContent = "✅ BibTeX Copied!";
          setTimeout(() => {
            bibBtn.textContent = "📋 Copy BibTeX";
          }, 1600);
        } catch (_) {}
      });

      bar.appendChild(pdfBtn);
      bar.appendChild(bibBtn);

      if (isPdf) {
        const absLink = document.createElement("a");
        absLink.className = "zen-pp-btn";
        absLink.href = meta.absUrl;
        absLink.target = "_blank";
        absLink.rel = "noopener noreferrer";
        absLink.textContent = "📄 Abstract";
        absLink.title = "Open arXiv abstract page";
        bar.appendChild(absLink);
      }

      target.appendChild(bar);
    } finally {
      arxivEnhancing = false;
    }
  }

  function run() {
    if (location.hostname.includes("github.com")) {
      enhanceGitHub();
    } else if (location.hostname.includes("arxiv.org")) {
      enhanceArxiv();
    }
  }

  let runTimer = null;
  function scheduleRun() {
    if (runTimer) clearTimeout(runTimer);
    runTimer = setTimeout(() => {
      runTimer = null;
      run();
    }, 100);
  }

  run();
  document.addEventListener("turbo:load", run);
  document.addEventListener("turbo:render", run);
  window.addEventListener("popstate", run);
  const observer = new MutationObserver(() => scheduleRun());
  observer.observe(document.documentElement || document, { childList: true, subtree: true });
})();
