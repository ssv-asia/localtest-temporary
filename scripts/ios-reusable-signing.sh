#!/usr/bin/env bash
# Local-only signing material setup. This script never creates/revokes an Apple credential.
set +x
set -euo pipefail
umask 077
: "\${RUNNER_TEMP:?GitHub runner temporary directory is required}"
[[ "$RUNNER_TEMP" = /* && "$RUNNER_TEMP" != / && -d "$RUNNER_TEMP" ]]
script_dir="$(cd "$(dirname "$0")" && pwd)"
work="$RUNNER_TEMP/expert-ai-reusable-signing"
keychain="$work/distribution.keychain-db"
installed="$work/installed-profiles.txt"
prior="$work/prior-keychains.txt"
export_plist="$RUNNER_TEMP/ExportOptions.plist"
profile_dir="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"

cleanup() {
  [[ -d "$work" && ! -L "$work" ]] || return 0
  if [[ -f "$installed" ]]; then
    while IFS= read -r file; do
      [[ "$file" == "$profile_dir/"*.mobileprovision ]] || continue
      local uuid="\${file##*/}"
      [[ "$uuid" =~ ^[A-Za-z0-9-]{36}\.mobileprovision$ ]] || continue
      # Don't delete a credential another tool changed after this job installed it.
      if cmp -s "$file" "$work/$uuid"; then rm -f -- "$file"; fi
    done < "$installed"
  fi
  if [[ -f "$prior" ]]; then
    local previous=() row
    while IFS= read -r row; do
      if [[ "$row" =~ ^[[:space:]]*\"([^\"]+)\"[[:space:]]*$ ]]; then
        previous+=("\${BASH_REMATCH[1]}")
      fi
    done < "$prior"
    if [[ \${#previous[@]} -gt 0 ]]; then
      security list-keychains -d user -s "\${previous[@]}" >/dev/null 2>&1 || true
    fi
  fi
  security delete-keychain "$keychain" >/dev/null 2>&1 || true
  if cmp -s "$export_plist" "$work/ExportOptions.plist"; then rm -f -- "$export_plist"; fi
  # Fixed leaf under RUNNER_TEMP; never delete an arbitrary supplied path.
  rm -rf -- "$work"
}

case "\${1:-}" in
  cleanup) cleanup; exit 0 ;;
  prepare) [[ $# -eq 2 && -d "$2" && ! -e "$work" && ! -L "$work" && ! -e "$export_plist" && ! -L "$export_plist" ]] ;;
  *) printf '%s\n' 'Use prepare <generated .xcodeproj> or cleanup.' >&2; exit 2 ;;
esac
: "\${APPLE_DISTRIBUTION_P12_PASSWORD:?Existing distribution P12 password is required}"
mkdir -m 700 -- "$work"
trap 'result=$?; if [[ $result -ne 0 ]]; then cleanup; fi; exit "$result"' EXIT

python3 "$script_dir/ios-reusable-signing.py" decode "$work"
password="$APPLE_DISTRIBUTION_P12_PASSWORD"
unset APPLE_DISTRIBUTION_P12_PASSWORD APPLE_DISTRIBUTION_P12_B64 APPLE_APP_STORE_APP_PROFILE_B64 APPLE_APP_STORE_SHARE_PROFILE_B64
random_password="$(openssl rand -hex 32)"
security list-keychains -d user > "$prior"
security create-keychain -p "$random_password" "$keychain"
security set-keychain-settings -lut 21600 "$keychain"
security unlock-keychain -p "$random_password" "$keychain"
if ! security import "$work/distribution.p12" -k "$keychain" -P "$password" \
    -T /usr/bin/codesign -T /usr/bin/security >/dev/null 2>&1; then
  printf '%s\n' 'Could not import the existing Apple Distribution private key and certificate.' >&2
  exit 1
fi
rm -f -- "$work/distribution.p12"
unset password
# Import one explicitly targeted certificate; do not grant all applications key permissions.
security set-key-partition-list -S apple-tool:,apple: -s -k "$random_password" "$keychain" >/dev/null 2>&1
unset random_password
security find-identity -v -p codesigning "$keychain" > "$work/identities.txt"
for item in app share; do
  if ! security cms -D -i "$work/$item.mobileprovision" > "$work/$item.plist" 2>/dev/null; then
    printf '%s\n' 'An existing App Store provisioning profile could not be decoded.' >&2
    exit 1
  fi
done
python3 "$script_dir/ios-reusable-signing.py" configure "$work"

mkdir -p -- "$profile_dir"
for item in app share; do
  uuid=$(/usr/libexec/PlistBuddy -c 'Print :UUID' "$work/$item.plist")
  filename="$uuid.mobileprovision"
  configured="$profile_dir/$filename"
  if [[ -L "$configured" ]]; then
    printf '%s\n' 'An existing provisioning-profile path is a symlink; refusing to replace it.' >&2; exit 1
  fi
  if [[ -e "$configured" ]]; then
    if ! cmp -s "$configured" "$work/$item.mobileprovision"; then
      printf '%s\n' 'An installed profile has the same UUID but different content; refusing to replace it.' >&2; exit 1
    fi
  else
    cp -- "$work/$item.mobileprovision" "$work/$filename"
    printf '%s\n' "$configured" >> "$installed"
    (set -o noclobber; cat "$work/$filename" > "$configured")
  fi
done
previous=()
while IFS= read -r row; do
  if [[ "$row" =~ ^[[:space:]]*\"([^\"]+)\"[[:space:]]*$ ]]; then
    previous+=("\${BASH_REMATCH[1]}")
  fi
done < "$prior"
security list-keychains -d user -s "$keychain" "\${previous[@]}"
ruby "$script_dir/ios-reusable-signing-project.rb" "$2" "$work/configuration.json"
cp -- "$work/ExportOptions.plist" "$export_plist"
printf '%s\n' 'Existing Apple Distribution identity and both exact App Store profiles validated; Release signing is manual.'
