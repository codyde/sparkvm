#!/usr/bin/env bash
# Run inside an archlinux:base builder, never in the guest.
set -euo pipefail
mkdir -p /rootfs/var/lib/pacman /packages /out
cd /packages
cat >/tmp/arm.conf <<'EOF'
[options]
Architecture = aarch64
SigLevel = Required DatabaseOptional
ParallelDownloads = 6
NoExtract = usr/share/man/* usr/share/locale/* usr/share/info/*
[core]
Server = https://mirrors.dotsrc.org/archlinuxarm/aarch64/core
[extra]
Server = https://mirrors.dotsrc.org/archlinuxarm/aarch64/extra
EOF
if ! compgen -G '*.pkg.tar.xz' >/dev/null; then
  pacman --root /rootfs --config /tmp/arm.conf -Sy
  pacman --root /rootfs --config /tmp/arm.conf -Sp --print-format '%l' --noconfirm \
    filesystem bash coreutils util-linux grep sed gawk procps-ng iproute2 \
    ca-certificates curl git openssh python pacman archlinuxarm-keyring |
    xargs -P 6 -n1 bash -ec 'curl --retry 3 -fsSLO "$1"; curl --retry 3 -fsSLO "$1.sig"' _
fi
bsdtar -xOf archlinuxarm-keyring-*.pkg.tar.xz usr/share/pacman/keyrings/archlinuxarm.gpg |
  gpg --dearmor >/tmp/arm.gpg
key=68B3537F39A313B3E574D06777193F152BDBE6A6
for pkg in *.pkg.tar.xz; do
  gpgv --keyring /tmp/arm.gpg --status-fd 1 "$pkg.sig" "$pkg" | grep -F "VALIDSIG $key "
done
# Only install packages verified above. Don't run target-architecture hooks on the host.
echo -e '[options]\nArchitecture = aarch64\nLocalFileSigLevel = Never\nNoExtract = usr/share/man/* usr/share/locale/* usr/share/info/*' >/tmp/offline.conf
mkdir /tmp/masked
for pkg in *.pkg.tar.xz; do
  bsdtar -tf "$pkg" | sed -n 's|^usr/share/libalpm/hooks/\(.*\.hook\)$|\1|p'
done | while read -r hook; do ln -sf /dev/null "/tmp/masked/$hook"; done
pacman --config /tmp/offline.conf --root /rootfs --hookdir /tmp/masked --noscriptlet --noconfirm -U ./*.pkg.tar.xz
systemd-sysusers --root=/rootfs
cd /rootfs
ln -sf ../usr/lib/os-release etc/os-release
ln -sf /run/kw-lower/bin/hostname usr/bin/hostname
mkdir -p usr/share/sparkvm etc/pacman.d/gnupg
chmod 700 etc/pacman.d/gnupg
gpg --homedir etc/pacman.d/gnupg --batch --import /tmp/arm.gpg
echo "$key:6:" | gpg --homedir etc/pacman.d/gnupg --import-ownertrust
cp /tmp/arm.conf etc/pacman.conf
sed -i '/^NoExtract/d' etc/pacman.conf
pacman --root /rootfs --config /tmp/arm.conf -Q >usr/share/sparkvm/arch-packages.txt
# kw-init generates the trust bundle on ARM64; the builder cannot run guest binaries.
grep -q '^sshd:' etc/passwd || echo 'sshd:x:74:74:Privilege-separated SSH:/var/empty:/usr/bin/nologin' >>etc/passwd
mkdir -p var/empty
echo sparkvm >usr/lib/kw-distro
install -Dm755 /kw-init usr/local/sbin/kw-init
mkfs.ext4 -q -F -m 0 -L kwroot -d /rootfs /arch.ext4 1G
gzip -1c /arch.ext4 >/out/arch.ext4.gz
