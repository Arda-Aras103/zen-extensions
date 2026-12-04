# Zen CleanLink (URL Tracker Stripper & Link Unshortener)

A Manifest V2 WebExtension for Zen Browser and Firefox that automatically strips tracking parameters (`utm_*`, `fbclid`, `gclid`, `si`, etc.), unwraps redirect wrappers, and resolves shortened URLs (`bit.ly`, `t.co`, `lnkd.in`, `tinyurl.com`, `rb.gy`, and more).

## Features

- **Automatic Tracking Parameter Stripping (`webRequest.onBeforeRequest`):**
  - Removes parameters such as `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`, `utm_id`, `fbclid`, `gclid`, `dclid`, `msclkid`, `twclid`, `ttclid`, `igshid`, `mc_eid`, `yclid`, `_hsenc`, `_hsmi`, `mkt_tok`, `rb_clickid`, `s_kwcid`, `trk`, `ref_src`, and `si` (YouTube/Spotify) before pages load.
  - Displays per-tab and cumulative stripped tracker counts via the toolbar badge and popup.
  - Includes a per-domain exemption toggle (**Disable on this site**).
- **Redirect Wrapper Unwrapping & Link Unshortening:**
  - Directly extracts target URLs from Google (`google.com/url?q=`), Facebook (`l.facebook.com/l.php?u=`), YouTube (`youtube.com/redirect?q=`), Steam (`steamcommunity.com/linkfilter/?url=`), Reddit (`out.reddit.com`), and LinkedIn wrappers.
  - Resolves shortened URLs (`bit.ly`, `t.co`, `lnkd.in`, `tinyurl.com`, `rb.gy`, `is.gd`, `buff.ly`, `ow.ly`, `cutt.ly`, `shorturl.at`, `rebrand.ly`, `youtu.be`, `redd.it`) via background `HEAD`/`GET` requests and strips tracking parameters from the final destination.
- **In-Page Shadow DOM Toast & `Alt + Hover` Preview:**
  - Hover over any link while holding `Alt` (or use the context menu) to inspect removed parameters and redirect hops in an isolated Shadow DOM card, with one-click copy, VirusTotal lookup, or open actions.
- **Keyboard Shortcut (`Alt+Shift+C`):**
  - Strips the active tab's URL, copies the clean URL to the clipboard, and shows an in-page notification card.

## Installation (Zen Browser / Firefox)

1. Package the extension:
   ```bash
   bash package.sh
   ```
2. **Temporary install (`about:debugging`):** Open `about:debugging#/runtime/this-firefox` -> **Load Temporary Add-on...** -> select `./manifest.json`.
3. **Persistent install (`about:addons`):** With `xpinstall.signatures.required = false` in `about:config`, install `./zen-cleanlink.xpi` via **Install Add-on From File...**.
