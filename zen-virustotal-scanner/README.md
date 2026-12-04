# Zen VirusTotal Scanner

A **Manifest V2 (MV2)** WebExtension for **Zen Browser / Firefox** (`browser.*` API and `browser_specific_settings.gecko`; Chromium MV3 is not targeted) that scans URLs, Domains, IPv4 addresses, and local files (SHA-256) via the VirusTotal v3 API.

## Features

1. **Context Menu & In-Page Shadow DOM Result Card:**
   - Scan any link, highlighted text (hashes MD5/SHA-1/SHA-256, IPs, domains, or defanged IOCs like `hxxps://evil[.]com`), current page URL, or page domain via right-click.
   - Displays scan status (`0/94`, malicious engine detections) in an isolated dark-themed Shadow DOM toast without leaving your tab.
2. **Popup Interface & Privacy-First Local SHA-256 File Check:**
   - One-click active tab URL scan (`Alt+Shift+V`), domain scan, `VT Web` shortcut, and smart query input (URL / Domain / IPv4 / Hash).
   - **Local File Hashing:** Dropping or selecting a file computes its SHA-256 digest locally in the browser using Web Crypto API (`crypto.subtle.digest('SHA-256')`) before querying VirusTotal, offering an optional explicit upload button (with HTTPS large-file `upload_url` support) only if the hash is unknown.
   - Stores the last 50 scan summaries locally in `storage.local`.

## API Key Setup (Free Tier)

1. Copy your free VirusTotal v3 key from [virustotal.com/gui/my-apikey](https://www.virustotal.com/gui/my-apikey).
2. Click the extension toolbar icon -> **🔑 API**, paste your key, and click **Save**.

## Installation (Zen Browser / Firefox)

### Option 1: Temporary Developer Mode (`about:debugging`)
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on...** and select `./manifest.json`.

### Option 2: Persistent `.xpi` Package
1. Build `./zen-virustotal-scanner.xpi` using:
   ```bash
   ./package.sh
   ```
2. Verify `xpinstall.signatures.required` is `false` in `about:config`, then open `about:addons` -> gear icon -> **Install Add-on From File...** and select `./zen-virustotal-scanner.xpi`.
