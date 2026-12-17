#!/bin/sh
# curl -fsSL https://sparkvm.up.railway.app/install.sh | sh
set -eu
die() { printf 'sparkvm: %s\n' "$*" >&2; exit 1; }
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) ;;
  *) die "The prebuilt CLI requires Linux x86-64. See https://github.com/codyde/sparkvm#build-and-verify" ;;
esac
for tool in curl sha256sum mktemp; do
  command -v "$tool" >/dev/null || die "Install $tool first."
done
bin=${SPARKVM_BIN_DIR:-"$HOME/.local/bin"}
mkdir -p "$bin"
tmp=$(mktemp -d "$bin/.sparkvm.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
trap 'exit 1' HUP INT TERM
base=https://github.com/codyde/sparkvm/releases/latest/download
for file in sparkvm.sha256 sparkvm; do
  curl -fsSL --proto '=https' --retry 3 "$base/$file" -o "$tmp/$file"
done
expected=$(awk '$2 == "sparkvm" {print $1}' "$tmp/sparkvm.sha256")
actual=$(sha256sum < "$tmp/sparkvm")
[ "${actual%% *}" = "$expected" ] || die "SHA-256 mismatch. Try again."
chmod 755 "$tmp/sparkvm"
"$tmp/sparkvm" --version || die "Cannot run this release. Check your glibc version."
mv -fT "$tmp/sparkvm" "$bin/sparkvm"
printf 'Installed %s/sparkvm\n' "$bin"
case ":$PATH:" in
  *":$bin:"*) ;;
  *) printf 'Add this to your shell profile and run it now:\n  export PATH="%s:$PATH"\n' "$bin" ;;
esac
printf 'Start locally: sparkvm run\nConnect to a hosted VM: sparkvm ssh <machine-id>\n'
if ! command -v ssh >/dev/null || ! command -v ssh-keygen >/dev/null; then
  printf 'Install the OpenSSH client before connecting over SSH.\n'
fi
