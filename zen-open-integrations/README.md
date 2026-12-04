# Zen Open Integrations (Userscripts, uBlock Filters & XPI Debloat Tool)

A lightweight toolkit containing Violentmonkey/Tampermonkey userscripts, custom uBlock Origin cosmetic/telemetry filters, and an `.xpi` telemetry auditing & repackaging script for Zen Browser / Firefox.

## Directory Layout

```text
zen-open-integrations/
├── userscripts/
│   ├── zen-github-arxiv-powerpack.user.js  # GitHub & arXiv quick research helpers
│   └── zen-social-debloat.user.js          # LinkedIn Promoted & YouTube Shorts remover
├── ublock/
│   └── zen-custom-filters.txt              # Custom uBlock Origin cosmetic & telemetry filters
├── debloat-xpi.sh                          # Open-source .xpi telemetry audit & stripper
└── README.md
```

## 1. Userscripts (Violentmonkey / Tampermonkey)

### `userscripts/zen-github-arxiv-powerpack.user.js`
- **GitHub (`github.com/*/*`):** Adds quick **DeepWiki**, **GitIngest**, and **GitHub1s** navigation buttons to repository headers, plus a **Raw / Download** button on blob views.
- **arXiv (`arxiv.org/abs/*`):** Adds a **Named PDF Download** button (`[YYYY.NNNNN] Title.pdf`) and a one-click **Copy BibTeX** button.

### `userscripts/zen-social-debloat.user.js`
- **LinkedIn:** Detects and hides promoted/sponsored feed posts and job cards.
- **YouTube:** Hides homepage/subscription Shorts shelves (`ytd-rich-shelf-renderer[is-shorts]`, `ytd-reel-shelf-renderer`) and the sidebar Shorts entry.

## 2. uBlock Origin Custom Filters

Import `ublock/zen-custom-filters.txt` via **uBlock Origin Dashboard -> Filter lists -> Import...** (or paste into **My filters** and click **Apply changes**).

## 3. XPI Telemetry Audit & Stripper (`debloat-xpi.sh`)

Scans any `.xpi`, `.zip`, or unpacked extension directory for analytics/telemetry endpoints (`google-analytics.com`, `sentry.io`, `mixpanel.com`, `amplitude.com`, `segment.io`, `posthog.com`), optionally neutralizes them (`--strip`), and outputs an unsigned `.xpi`:

```bash
# Audit telemetry references only and repackage:
./debloat-xpi.sh ../zen-recon-hub/zen-recon-hub.xpi

# Strip telemetry domains and write a clean .xpi:
./debloat-xpi.sh example-addon.xpi clean-addon.xpi --strip
```
