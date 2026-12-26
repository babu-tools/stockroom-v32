#!/bin/zsh
# Local preview of the prebuilt app. No installer, package downloads or remote binding.
set -eu
cd "${0:A:h}"
if [[ ! -f dist/index.html || ! -f dist/sw.js ]]; then
  print '配信用ファイルがありません。ソースから開く場合は先に pnpm build を実行してください。'
  exit 1
fi
runtime="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node"
if [[ ! -x "$runtime" ]]; then
  runtime="$(command -v node || true)"
fi
if [[ -z "$runtime" || ! -x "$runtime" ]]; then
  print 'このMacでプレビューするには Node.js が必要です。'
  exit 1
fi
if [[ "${1:-}" == "--no-open" ]]; then
  exec "$runtime" scripts/preview.mjs 8732
fi
exec "$runtime" scripts/preview.mjs 8732 --open
