# Zen Browser Custom Extension Roadmap (Backlog)

Completed extensions:
- ✅ **Zen Opportunity Hider** (`/home/ardaaras/antigravity/projects/desktop/zen-extensions/zen-open-integrations`)
- ✅ **Zen VirusTotal Scanner** (`/home/ardaaras/antigravity/projects/desktop/zen-extensions/zen-virustotal-scanner`)
- ✅ **Zen Recon Hub** (`/home/ardaaras/antigravity/projects/desktop/zen-extensions/zen-recon-hub`)
- ✅ **Zen CleanLink** (`/home/ardaaras/antigravity/projects/desktop/zen-extensions/zen-cleanlink`)
- ✅ **Zen GitHub X-Ray** (`/home/ardaaras/antigravity/projects/desktop/zen-extensions/zen-github-xray`)
- ✅ **Zen Linux Bridge** (`/home/ardaaras/antigravity/projects/desktop/zen-extensions/zen-linux-bridge`)
- ✅ **Zen Open Integrations (Userscripts, uBlock & XPI Debloat)** (`/home/ardaaras/antigravity/projects/desktop/zen-extensions/zen-open-integrations`)

---

## Completed Extension Designs (Reference Archive)

### 1. 🛡️ Zen Recon Hub (Shodan / DNS / Security Headers)
- **Goal:** Generate a one-click infrastructure and security X-ray of the current site or a selected IP/domain.
- **Core Features:**
  - **Shodan InternetDB API (Free & No API Key Required):** Open ports on the server IP (`80, 443, 22, 6379...`), known CVE vulnerabilities (`vulns`), CPEs, and hostnames.
  - **Network & Infrastructure Info:** IP, ASN, ISP/cloud provider (Cloudflare, AWS, Hetzner, etc.), country, and DNS/crt.sh subdomains.
  - **HTTP Security Headers Audit:** Grades the active page's `Content-Security-Policy (CSP)`, `Strict-Transport-Security (HSTS)`, `X-Frame-Options`, and `X-Content-Type-Options` status from A to F.

### 2. 🔗 Zen CleanLink (Link Unshortener & Tracker Stripper)
- **Goal:** Resolve shortened URLs and strip tracking parameters before clicking.
- **Core Features:**
  - **Hover / Context Menu Unshortener:** Resolves the final destination URL of short links like `bit.ly`, `t.co`, `lnkd.in` (LinkedIn redirects), `tinyurl.com`, and `rb.gy` in the background via `HEAD/GET` requests and previews them in a compact tooltip card.
  - **Automatic Parameter Stripping (`webRequest` / Copy):** Automatically strips tracking parameters such as `utm_source`, `utm_medium`, `utm_campaign`, `fbclid`, `gclid`, `igshid`, `trk`, and `ref_src` when copying links or navigating.
  - **VirusTotal Integration:** Sends the resolved final URL to `Zen VirusTotal Scanner` in one click.

---

## Open-Source Extension Customizations & System Integrations

### 8. 📜 Custom Violentmonkey / Tampermonkey Userscript Pack (`.user.js`)
- **Goal:** Run lightweight scripts through a single userscript manager instead of installing a separate extension for every small site tweak.
- **Candidate Scripts:**
  - **GitHub Quick Buttons:** Adds `deepwiki`, `github1s`, `gitingest`, and single-file download buttons to repository pages.
  - **arXiv Quick Tools:** Adds named PDF download, BibTeX copy, and abstract shortcut buttons on paper pages.
  - **LinkedIn & YouTube Cleaner:** Hides *Promoted* posts/listings on LinkedIn and removes Shorts shelves and distracting recommendations on YouTube.

### 9. 🧱 uBlock Origin Custom Filter List (`zen-custom-filters.txt`)
- **Goal:** Hide distracting UI components on frequently visited sites (DOM cosmetic filters) and block tracker/telemetry requests at the network level.
- **Scope:**
  - Permanently hide unnecessary side panels, "Recommended" boxes, and pop-ups on LinkedIn, X (Twitter), Reddit, YouTube, and news/career sites using `##` cosmetic rules.
  - Maintain a personal filter list in a single `.txt` file and subscribe to it as a *Custom Filter* in uBlock Origin.

### 10. 🔧 Open-Source Extension Forking & Telemetry Removal (De-bloat)
- **Goal:** Strip telemetry/analytics, forced account walls, or artificial paywalls from open-source extensions whose store builds are bloated, and repackage them as clean local `.xpi` builds.
- **Workflow:**
  - Clone the target extension's GitHub repo -> Strip analytics/tracking endpoints -> Wire in your own API key (LLM, translation, etc.) directly -> Build a custom unsigned `.xpi` via `package.sh`.

### 11. 🐧 Linux / Fedora Native Tool Bridge (Native Messaging / Localhost Bridge)
- **Goal:** Connect Zen Browser directly with local Fedora/KDE command-line tools (`yt-dlp`, `mpv`, `aria2c`, `notify-send`, `kquicklook`).
- **Use Cases:**
  - **Context Menu -> `Open with mpv`:** Launch YouTube or Twitch streams directly in hardware-accelerated `mpv` without browser overhead.
  - **Context Menu -> `Download with yt-dlp`:** Download videos in the background as 1080p MP4 + subtitles to a configured folder and show a KDE desktop notification (`notify-send`) on completion.
  - **Context Menu -> `Download with aria2c`:** Hand off large ISO/archive downloads to the multi-connection `aria2c` engine instead of the browser downloader.

