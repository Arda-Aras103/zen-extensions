// ==UserScript==
// @name         Zen Social & Career Debloat (LinkedIn & YouTube)
// @namespace    https://zen.local/userscripts
// @version      1.0.0
// @description  Hides promoted/sponsored posts and job listings on LinkedIn; removes Shorts shelves (ytd-rich-shelf-renderer[is-shorts], ytd-reel-shelf-renderer) and distracting elements on YouTube.
// @author       Zen Open Integrations
// @match        https://www.linkedin.com/*
// @match        https://www.youtube.com/*
// @run-at       document-start
// ==/UserScript==

(function () {
  "use strict";

  const PROMOTED_PATTERNS = [
    /\bPromoted\b/i,
    /\bTanıtılan\b/i,
    /\bSponsorlu\b/i,
    /\bSponsored\b/i
  ];

  function injectStaticCSS() {
    if (document.getElementById("zen-social-debloat-css")) return true;
    const mountTarget = document.head || document.documentElement;
    if (!mountTarget) return false;
    const style = document.createElement("style");
    style.id = "zen-social-debloat-css";
    style.textContent = `
      /* YouTube Shorts shelves & navigation clutter */
      ytd-rich-shelf-renderer[is-shorts],
      ytd-reel-shelf-renderer,
      ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts]),
      ytd-guide-entry-renderer:has(a[title="Shorts"]),
      ytd-mini-guide-entry-renderer[aria-label="Shorts"],
      ytd-merch-shelf-renderer,
      ytd-statement-banner-renderer {
        display: none !important;
      }

      /* LinkedIn Ad banners & right rail ads */
      .ad-banner-container,
      section.ad-banner,
      iframe[data-ad-banner],
      [data-view-name="ad-unit"] {
        display: none !important;
      }

      .zen-hidden-promoted {
        display: none !important;
      }
    `;
    mountTarget.appendChild(style);
    return true;
  }

  function cleanLinkedInPromoted() {
    if (!location.hostname.includes("linkedin.com")) return;

    // 1. Feed posts matching promoted patterns
    const feedItems = document.querySelectorAll(
      ".feed-shared-update-v2, .occludable-update, [data-urn^='urn:li:activity:']"
    );
    feedItems.forEach((post) => {
      if (post.classList.contains("zen-hidden-promoted")) return;
      const subDesc = post.querySelector(
        ".update-components-actor__sub-description, .feed-shared-actor__sub-description, span.update-components-actor__description"
      );
      const text = ((subDesc ? subDesc.textContent : post.textContent) || "").slice(0, 450);
      if (PROMOTED_PATTERNS.some((re) => re.test(text))) {
        post.classList.add("zen-hidden-promoted");
      }
    });

    // 2. Job cards matching promoted patterns
    const jobCards = document.querySelectorAll(
      ".job-card-container, .jobs-search-results__list-item, li.scaffold-layout__list-item"
    );
    jobCards.forEach((card) => {
      if (card.classList.contains("zen-hidden-promoted")) return;
      const footerText = (
        card.querySelector(".job-card-container__footer-item, .job-card-list__footer-wrapper") || card
      ).textContent;
      if (PROMOTED_PATTERNS.some((re) => re.test(footerText))) {
        card.classList.add("zen-hidden-promoted");
      }
    });
  }

  let debloatTimer = null;
  function scheduleDebloat() {
    if (!location.hostname.includes("linkedin.com")) return;
    if (debloatTimer) clearTimeout(debloatTimer);
    debloatTimer = setTimeout(() => {
      debloatTimer = null;
      cleanLinkedInPromoted();
    }, 200);
  }

  injectStaticCSS();
  const observer = new MutationObserver((mutations) => {
    injectStaticCSS();
    if (!location.hostname.includes("linkedin.com")) return;
    for (const m of mutations) {
      if (m.addedNodes && m.addedNodes.length > 0) {
        scheduleDebloat();
        break;
      }
    }
  });

  observer.observe(document.documentElement || document, {
    childList: true,
    subtree: true
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      injectStaticCSS();
      scheduleDebloat();
    });
  } else {
    scheduleDebloat();
  }
})();
