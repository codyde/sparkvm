#!/bin/sh
set -eu
# Run in a disposable Alpine builder, without executing guest binaries.
apk add --no-cache e2fsprogs
mkdir /rootfs
wget -q https://dl-cdn.alpinelinux.org/alpine/v3.22/releases/aarch64/alpine-minirootfs-3.22.8-aarch64.tar.gz -O /base.tar.gz
echo '36091efacd083c1cf5a8c837272530bff4fc72db1fbfdef559f52de0d890bca4  /base.tar.gz' | sha256sum -c -
tar -xzf /base.tar.gz -C /rootfs
apk --root /rootfs --arch aarch64 --no-scripts --no-cache add \
  bash openssh-server openssh-keygen openssh-sftp-server curl ca-certificates-bundle \
  git python3 coreutils util-linux-misc
cd /rootfs
sed -i 's|^root:[^:]*:|root:*:|' etc/shadow
sed -i '/^root:/s|/bin/ash$|/bin/bash|' etc/passwd
test -x usr/bin/setsid
test -x usr/sbin/sshd
mkdir -p usr/local/sbin
cp /build/kw-init usr/local/sbin/
chmod 755 usr/local/sbin/kw-init
echo sparkvm >usr/lib/kw-distro
mkfs.ext4 -q -F -m 0 -L kwroot -d /rootfs /disk.ext4 160M
gzip -c /disk.ext4 > /build/spark.ext4.gz
