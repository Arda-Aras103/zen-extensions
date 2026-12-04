#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
OUT_ZIP="zen-virustotal-scanner.zip"
OUT_XPI="zen-virustotal-scanner.xpi"

rm -f "$OUT_ZIP" "$OUT_XPI"

python3 - "$OUT_ZIP" "$OUT_XPI" <<'PY'
import os
import shutil
import sys
import zipfile

out_zip, out_xpi = sys.argv[1], sys.argv[2]
files = [
    "manifest.json",
    "background.js",
    "recon_bg.js",
    "content.js",
    "content.css",
    "popup.html",
    "popup.css",
    "popup.js",
    "recon_popup.js",
    "icons/icon.svg",
]

with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
    for rel_path in files:
        if not os.path.isfile(rel_path):
            raise FileNotFoundError(f"Missing required extension file: {rel_path}")
        zf.write(rel_path, rel_path)

shutil.copyfile(out_zip, out_xpi)
size = os.path.getsize(out_zip)
print(f"Created {out_zip} and {out_xpi} ({len(files)} files, total {size} bytes)")
PY

chmod 644 "$OUT_ZIP" "$OUT_XPI"
