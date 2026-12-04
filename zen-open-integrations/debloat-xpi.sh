#!/usr/bin/env bash
# ==============================================================================
# Zen Open Integrations — debloat-xpi.sh
# Unpacks open-source .xpi / .zip extensions or directories, audits known
# telemetry/analytics services (Google Analytics, Sentry, Mixpanel, Amplitude,
# Segment, PostHog), neutralizes them, and repackages a clean unsigned .xpi.
# ==============================================================================
set -euo pipefail

usage() {
  cat <<EOF
Usage:
  $(basename "$0") <input.xpi|input.zip|extension-dir> [output.xpi] [--strip]

Options:
  --strip   Neutralizes detected telemetry/analytics domains by redirecting them
            to 127.0.0.1, strips META-INF signatures, and repackages.

Examples:
  $(basename "$0") ./example-addon.xpi
  $(basename "$0") ./example-addon.xpi ./example-addon-clean.xpi --strip
EOF
}

if [[ $# -lt 1 ]] || [[ "${1:-}" == "-h" ]] || [[ "${1:-}" == "--help" ]]; then
  usage
  exit 0
fi

INPUT_PATH="$1"
OUTPUT_XPI=""
STRIP_MODE=0

shift
for arg in "$@"; do
  if [[ "$arg" == "--strip" ]]; then
    STRIP_MODE=1
  elif [[ -z "$OUTPUT_XPI" ]]; then
    OUTPUT_XPI="$arg"
  fi
done

if [[ ! -e "$INPUT_PATH" ]]; then
  echo "❌ Error: '$INPUT_PATH' not found." >&2
  exit 1
fi

BASENAME="$(basename "$INPUT_PATH")"
STEM="${BASENAME%.*}"
if [[ -z "$OUTPUT_XPI" ]]; then
  OUTPUT_XPI="$(pwd)/${STEM}-debloated.xpi"
fi

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

echo "🔍 [1/4] Preparing source: $INPUT_PATH"
if [[ -d "$INPUT_PATH" ]]; then
  cp -a "$INPUT_PATH"/. "$WORK_DIR"/
else
  python3 - "$INPUT_PATH" "$WORK_DIR" <<'PY'
import os, sys, zipfile
src, dst = sys.argv[1], os.path.realpath(sys.argv[2])
with zipfile.ZipFile(src, 'r') as zf:
    for member in zf.infolist():
        if member.filename.startswith('/') or '..' in os.path.normpath(member.filename).split(os.sep):
            raise ValueError(f"Unsafe zip entry path: {member.filename}")
        if (member.external_attr >> 16) & 0o170000 == 0o120000:
            raise ValueError(f"Unsafe symlink entry in zip: {member.filename}")
        target = os.path.realpath(os.path.join(dst, member.filename))
        if target != dst and not target.startswith(dst + os.sep):
            raise ValueError(f"Zip-slip path traversal detected: {member.filename}")
    zf.extractall(dst)
PY
fi

# Remove Mozilla signature directory so modified package can load cleanly as unsigned XPI
rm -rf "$WORK_DIR/META-INF" "$WORK_DIR/.git"

TELEMETRY_DOMAINS=(
  "google-analytics.com"
  "googletagmanager.com"
  "sentry.io"
  "mixpanel.com"
  "amplitude.com"
  "segment.io"
  "segment.com"
  "posthog.com"
  "hotjar.com"
)

echo "🛡️  [2/4] Running telemetry & analytics audit..."
FOUND_COUNT=0
for domain in "${TELEMETRY_DOMAINS[@]}"; do
  MATCHES=$(grep -rnIF "$domain" "$WORK_DIR" || true)
  if [[ -n "$MATCHES" ]]; then
    echo "   ⚠️  Detected [$domain]:"
    echo "$MATCHES" | head -n 5 | sed 's/^/      /'
    FOUND_COUNT=$((FOUND_COUNT + 1))

    if [[ "$STRIP_MODE" -eq 1 ]]; then
      python3 - "$WORK_DIR" "$domain" <<'PY'
import json, os, re, sys
root_dir, target = sys.argv[1], sys.argv[2]
escaped = re.escape(target)
url_re = re.compile(
    r'(?:https?|wss?)://(?:[A-Za-z0-9-]+\.)*' + escaped + r'(?=[:/?#"\'\s`\\),]|$)',
    re.IGNORECASE,
)
proto_rel_re = re.compile(
    r'(?<![:\w])//(?:[A-Za-z0-9-]+\.)*' + escaped + r'(?=[:/?#"\'\s`\\),]|$)',
    re.IGNORECASE,
)
quoted_host_re = re.compile(
    r'(["\'`])(?:[A-Za-z0-9-]+\.)*' + escaped + r'(:\d+)?\1',
    re.IGNORECASE,
)
domain_re = re.compile(r'(?:^|[./])' + escaped + r'(?:[:/]|$)', re.IGNORECASE)

def clean_csp(csp_str):
    if not isinstance(csp_str, str):
        return csp_str
    parts = [p for p in csp_str.split() if target.lower() not in p.lower()]
    return " ".join(parts)

manifest_path = os.path.join(root_dir, "manifest.json")
for root, _, files in os.walk(root_dir):
    for name in files:
        p = os.path.join(root, name)
        if os.path.abspath(p) == os.path.abspath(manifest_path):
            try:
                with open(p, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                changed = False
                for key in ("permissions", "optional_permissions", "host_permissions"):
                    val = data.get(key)
                    if isinstance(val, list):
                        filtered = [
                            item for item in val
                            if not (isinstance(item, str) and domain_re.search(item))
                        ]
                        if filtered != val:
                            data[key] = filtered
                            changed = True
                csp = data.get("content_security_policy")
                if isinstance(csp, str) and target.lower() in csp.lower():
                    data["content_security_policy"] = clean_csp(csp)
                    changed = True
                elif isinstance(csp, dict):
                    for sub_k, sub_v in list(csp.items()):
                        if isinstance(sub_v, str) and target.lower() in sub_v.lower():
                            csp[sub_k] = clean_csp(sub_v)
                            changed = True
                if changed:
                    with open(p, 'w', encoding='utf-8') as f:
                        json.dump(data, f, indent=2)
                        f.write("\n")
            except Exception:
                pass
            continue
        if name.endswith(('.js', '.json', '.html', '.mjs', '.ts')):
            try:
                with open(p, 'r', encoding='utf-8') as f:
                    content = f.read()
                if target.lower() in content.lower():
                    updated = url_re.sub(
                        lambda m: ('ws://127.0.0.1' if m.group(0).lower().startswith('ws') else 'http://127.0.0.1'),
                        content,
                    )
                    updated = proto_rel_re.sub('//127.0.0.1', updated)
                    updated = quoted_host_re.sub(
                        lambda m: f"{m.group(1)}127.0.0.1{m.group(2) or ''}{m.group(1)}",
                        updated,
                    )
                    if updated != content:
                        with open(p, 'w', encoding='utf-8') as f:
                            f.write(updated)
            except Exception:
                pass
PY
      echo "   ✂️  Neutralized '$domain' (stripped from manifest.json, sinkholed in bundle files)."
    fi
  fi
done

if [[ "$FOUND_COUNT" -eq 0 ]]; then
  echo "   ✅ No known telemetry/analytics services found (Clean!)."
fi

echo "📦 [3/4] Checking manifest.json..."
if [[ ! -f "$WORK_DIR/manifest.json" ]]; then
  echo "❌ Error: manifest.json not found in root directory!" >&2
  exit 1
fi

echo "🚀 [4/4] Creating clean .xpi archive: $OUTPUT_XPI"
python3 - "$WORK_DIR" "$OUTPUT_XPI" <<'PY'
import os, sys, zipfile
src_dir, out_xpi = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out_xpi, 'w', compression=zipfile.ZIP_DEFLATED) as zf:
    for root, dirs, files in os.walk(src_dir):
        dirs.sort()
        files.sort()
        for file in files:
            full_path = os.path.join(root, file)
            rel_path = os.path.relpath(full_path, src_dir)
            zf.write(full_path, rel_path)
PY

chmod 644 "$OUTPUT_XPI"
echo "✅ Done: $OUTPUT_XPI ($(wc -c < "$OUTPUT_XPI") bytes)"
