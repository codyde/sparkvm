#!/bin/sh
set -eu
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y --no-install-recommends \
    bash ca-certificates curl git openssh-server python3 procps iproute2
# Host keys belong to a running VM, never to the shared base disk.
rm -f /etc/ssh/ssh_host_* /tmp/build.sh
rm -rf /var/lib/apt/lists/* /var/cache/apt/* /usr/share/man/*
# Keep Debian's copyright files (including symlinked package directories)
# and common license texts. Record the source version, including binNMUs.
mkdir -p /usr/share/sparkvm
dpkg-query -W -f='${binary:Package}\t${Version}\t${source:Package}\t${source:Version}\n' \
    > /usr/share/sparkvm/debian-packages.tsv
test -s /usr/share/doc/bash/copyright
test -s /usr/share/common-licenses/GPL-2
sed -i 's|^root:[^:]*:|root:*:|' /etc/shadow
sed -i 's|http://deb.debian.org|https://deb.debian.org|g' /etc/apt/sources.list.d/debian.sources
echo sparkvm >/usr/lib/kw-distro
