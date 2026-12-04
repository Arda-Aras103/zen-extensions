# Zen Extensions

Curated WebExtensions (Manifest V2) and userscript/uBlock integrations for Zen Browser / Firefox:

- **`zen-cleanlink/`** — Automatic tracking parameter stripper (`utm_*`, `fbclid`, `gclid`, `si`), redirect unwrapper, and short-URL resolver.
- **`zen-virustotal-scanner/`** — **Zen VirusTotal & Recon (v1.1.0)**: VirusTotal v3 URL/domain/IP/local-SHA256 scanner merged with keyless Shodan InternetDB, HTTP Security Headers (`A+`–`F`), Cloudflare DoH DNS, and `crt.sh` subdomain recon.
- **`zen-open-integrations/`** — Tampermonkey userscripts (GitHub/arXiv powerpack, LinkedIn/YouTube Shorts debloat) and custom uBlock Origin filters.

## Packaging

```bash
bash zen-cleanlink/package.sh
bash zen-virustotal-scanner/package.sh
```
