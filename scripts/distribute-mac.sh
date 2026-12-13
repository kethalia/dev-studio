#!/bin/bash
set -euo pipefail

: "${MAC_CERTIFICATE_P12_BASE64:?Missing Developer ID Application certificate}"
: "${MAC_CERTIFICATE_PASSWORD:?Missing certificate password}"
: "${APPLE_ID:?Missing Apple ID}"
: "${APPLE_APP_SPECIFIC_PASSWORD:?Missing notary password}"
: "${APPLE_TEAM_ID:?Missing Apple team}"
[[ "$APPLE_TEAM_ID" =~ ^[A-Z0-9]{10}$ ]] || exit 1

umask 077
scratch="$(mktemp -d "$RUNNER_TEMP/dev-studio.XXXXXXXX")"
keychain="$scratch/signing.keychain-db"
password="$(openssl rand -hex 32)"
previous=()
while IFS= read -r entry; do
  previous+=("$entry")
done < <(security list-keychains -d user | sed -E 's/^ *"//;s/"$//')

cleanup() {
  security list-keychains -d user -s "${previous[@]}" || true
  security delete-keychain "$keychain" || true
  rm -f "$scratch/identity.p12"
  rmdir "$scratch" || true
}
trap cleanup EXIT
security create-keychain -p "$password" "$keychain"
security set-keychain-settings -lut 5400 "$keychain"
security unlock-keychain -p "$password" "$keychain"
security list-keychains -d user -s "$keychain" "${previous[@]}"
printf '%s' "$MAC_CERTIFICATE_P12_BASE64" | base64 -D > "$scratch/identity.p12"
security import "$scratch/identity.p12" -k "$keychain" -P "$MAC_CERTIFICATE_PASSWORD" -T /usr/bin/codesign
rm -f "$scratch/identity.p12"
unset MAC_CERTIFICATE_PASSWORD MAC_CERTIFICATE_P12_BASE64
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" >/dev/null
identity="$(security find-identity -v -p codesigning "$keychain" |
  awk -F '"' -v team="($APPLE_TEAM_ID)" '$2 ~ /^Developer ID Application: / && index($2,team) { print $2 }')"
if [[ -z "$identity" || "$identity" == *$'\n'* ]]; then
  echo 'Expected exactly one valid Developer ID Application identity for this team.' >&2
  exit 1
fi
umask 022
DEV_STUDIO_DISTRIBUTION=1 MAC_SIGNING_IDENTITY="$identity" node scripts/package-mac.mjs
