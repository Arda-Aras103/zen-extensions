#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
OUT_ZIP="zen-cleanlink.zip"
OUT_XPI="zen-cleanlink.xpi"

rm -f "$OUT_ZIP" "$OUT_XPI"

python3 - "$OUT_ZIP" "$OUT_XPI" <<'PY'
import shutil
import sys
import zipfile

out_zip, out_xpi = sys.argv[1], sys.argv[2]
files = [
    "manifest.json",
    "background.js",
    "content.js",
    "content.css",
    "popup.html",
    "popup.css",
    "popup.js",
    "icons/icon.svg",
]

with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
    for path in files:
        zf.write(path, arcname=path)

shutil.copyfile(out_zip, out_xpi)
print(f"Created {out_zip} and {out_xpi} ({len(files)} files)")
PY

chmod 644 "$OUT_ZIP" "$OUT_XPI"
