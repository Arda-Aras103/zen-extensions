// ==UserScript==
// @name         Zen KMusic Opener (YouTube / YouTube Music -> KMusic)
// @namespace    https://github.com/Arda-Aras103/zen-extensions
// @version      1.0.0
// @description  Open any YouTube Music / YouTube track or playlist directly in native KMusic via kmusic:// URI handler (button + Alt+Shift+K + Alt+Shift+Click).
// @author       Arda Aras
// @match        https://music.youtube.com/*
// @match        https://www.youtube.com/*
// @match        https://youtu.be/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  "use strict";

  const BTN_ID = "zen-kmusic-open-btn";

  function extractTargetUrl(rawHref) {
    try {
      const u = new URL(rawHref, location.href);
      const host = u.hostname.replace(/^www\./, "");
      if (host !== "music.youtube.com" && host !== "youtube.com" && host !== "youtu.be") {
        return null;
      }
      if (host === "youtu.be" && u.pathname.length > 1) {
        return u.toString();
      }
      if (u.searchParams.get("v") || u.searchParams.get("list")) {
        return u.toString();
      }
      return null;
    } catch {
      return null;
    }
  }

  function pausePageVideo() {
    document.querySelectorAll("video").forEach((v) => {
      try {
        if (!v.paused) v.pause();
      } catch {}
    });
  }

  function openInKMusic(targetUrl) {
    if (!targetUrl) return;
    pausePageVideo();
    const kmusicUri = "kmusic://open?url=" + encodeURIComponent(targetUrl);
    const a = document.createElement("a");
    a.href = kmusicUri;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 250);
  }

  function ensureButton() {
    let btn = document.getElementById(BTN_ID);
    const target = extractTargetUrl(location.href);

    if (!target) {
      if (btn) btn.style.display = "none";
      return;
    }

    if (!btn) {
      btn = document.createElement("button");
      btn.id = BTN_ID;
      btn.type = "button";
      btn.textContent = "♪ Open in KMusic";
      btn.title = "Play in KMusic desktop app (Alt+Shift+K)";
      Object.assign(btn.style, {
        position: "fixed",
        right: "18px",
        bottom: location.hostname === "music.youtube.com" ? "88px" : "22px",
        zIndex: "2147483640",
        padding: "7px 13px",
        borderRadius: "8px",
        border: "1px solid #3b4261",
        background: "rgba(26, 27, 38, 0.92)",
        color: "#c0caf5",
        fontFamily: "system-ui, -apple-system, sans-serif",
        fontSize: "12.5px",
        fontWeight: "600",
        cursor: "pointer",
        boxShadow: "0 4px 14px rgba(0, 0, 0, 0.45)",
        backdropFilter: "blur(8px)",
        transition: "transform 120ms ease, border-color 120ms ease, color 120ms ease",
      });
      btn.addEventListener("mouseenter", () => {
        btn.style.borderColor = "#7aa2f7";
        btn.style.color = "#7aa2f7";
        btn.style.transform = "translateY(-1px)";
      });
      btn.addEventListener("mouseleave", () => {
        btn.style.borderColor = "#3b4261";
        btn.style.color = "#c0caf5";
        btn.style.transform = "translateY(0)";
      });
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const cur = extractTargetUrl(location.href);
        if (cur) openInKMusic(cur);
      });
      document.body.appendChild(btn);
    }

    btn.style.display = "inline-flex";
  }

  // Global keyboard shortcut inside YouTube / YT Music tabs: Alt+Shift+K
  window.addEventListener("keydown", (e) => {
    if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === "KeyK") {
      const cur = extractTargetUrl(location.href);
      if (cur) {
        e.preventDefault();
        openInKMusic(cur);
      }
    }
  });

  // Alt+Shift+Click on any YouTube / YT Music track or playlist link opens it straight in KMusic
  document.addEventListener(
    "click",
    (e) => {
      if (!(e.altKey && e.shiftKey)) return;
      const link = e.target && e.target.closest ? e.target.closest("a[href]") : null;
      if (!link) return;
      const target = extractTargetUrl(link.href);
      if (target) {
        e.preventDefault();
        e.stopPropagation();
        openInKMusic(target);
      }
    },
    true
  );

  // Handle SPA route transitions on YouTube / YouTube Music
  let lastHref = location.href;
  const tick = () => {
    if (location.href !== lastHref) {
      lastHref = location.href;
    }
    ensureButton();
  };

  ensureButton();
  window.addEventListener("yt-navigate-finish", tick);
  window.addEventListener("popstate", tick);
  setInterval(tick, 1200);
})();
