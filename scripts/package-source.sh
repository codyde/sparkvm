#!/usr/bin/env bash
# Run from the repository root against the exact guest disk being released.
set -euo pipefail
out=$(realpath -m "${1:?output directory required}")
mkdir -p "$out"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
src="$stage/sparkvm-source"
mkdir -p "$src/runtime" "$src/sparkvm"
git archive HEAD | tar -xC "$src/sparkvm"
git rev-parse HEAD > "$src/REVISION"
arch="${ARCH_SOURCE_DIR:?Set ARCH_SOURCE_DIR to the reviewed Arch source tree (see packaging/SOURCES.md)}"
gzip -dc guest/arch.ext4.gz > "$stage/disk"
debugfs -R 'cat /usr/share/sparkvm/arch-packages.txt' "$stage/disk" > "$src/arch-packages.txt"
cmp "$src/arch-packages.txt" "$src/sparkvm/guest/arch-packages.txt"
cmp "$src/arch-packages.txt" "$arch/arch-packages.txt"
(cd "$arch" && sha256sum --quiet -c SHA256SUMS)
tar -C "$arch" --transform='s,^\.,arch-source,' -cf "$out/arch-source.tar" .
(cd "$out" && sha256sum arch-source.tar > arch-source.tar.sha256)
gzip -dc guest/spark.ext4.gz > "$stage/disk"
debugfs -R 'cat /usr/share/sparkvm/debian-packages.tsv' "$stage/disk" > "$src/debian-packages.tsv"
cmp "$src/debian-packages.tsv" "$src/sparkvm/guest/debian-packages.tsv"
python3 scripts/debian-sources.py "$src/debian-packages.tsv" "$src/debian"
for distro in ubuntu alpine; do
  gzip -dc "guest/$distro.ext4.gz" > "$stage/disk"
  debugfs -R "cat /usr/share/sparkvm/$distro-packages.tsv" "$stage/disk" > "$src/$distro-packages.tsv"
  cmp "$src/$distro-packages.tsv" "$src/sparkvm/guest/$distro-packages.tsv"
done
python3 scripts/debian-sources.py "$src/ubuntu-packages.tsv" "$src/ubuntu"
python3 scripts/alpine-sources.py "$src/alpine-packages.tsv" "$src/alpine" "${APORTS_DIR:-$stage/aports}"
grep -q '"unkernel": "0.3.0-261211-8c60aa6"' "$src/sparkvm/ui/package.json"
cp "$src/sparkvm/packaging/SOURCES.md" "$src/README.md"
(
  cd "$src/runtime"
  git clone -q --depth 1 --branch v0.3.0-261211-8c60aa6 https://github.com/pithings/unkernel.git "$stage/upstream"
  test "$(git -C "$stage/upstream" rev-parse HEAD)" = 8c60aa603a3e57e385b2abc7217702faf9a6cf81
  git -C "$stage/upstream" archive --format=tar.gz --prefix=unkernel/ HEAD > unkernel-8c60aa6.tar.gz
  cargo vendor --locked -q --manifest-path "$stage/upstream/vk/naga/Cargo.toml" naga-vendor
  get() {
    curl -fsSL --retry 3 "$2" -o "$1"
    echo "$3  $1" | sha256sum -c -
  }
  get linux-7.3.8.tar.xz https://cdn.kernel.org/pub/linux/kernel/v7.x/linux-7.3.8.tar.xz \
    92e118f37ec9971bb20f91144cc5907fac4af7899f60109681ce2462e0e22eec
  get busybox-1.37.0.tar.bz2 https://busybox.net/downloads/busybox-1.37.0.tar.bz2 \
    3311dff32e746499f4df0d5df04d7eb396382d7e108bb9250e7b519b837043a4
  get aports-b52cea3.tar.gz https://codeload.github.com/alpinelinux/aports/tar.gz/b52cea3aa8201f39769a614bd1a3d422eafc8a1c \
    70b2d8f2bd6d88139c0b9e870a59f6d42b3f2dcbdfcb918f98eb87ac11decd73
  get virglrenderer-ca50e00.tar.gz https://gitlab.freedesktop.org/virgl/virglrenderer/-/archive/ca50e008863837e094747a69974dde3ae148aeaa/virglrenderer-ca50e008863837e094747a69974dde3ae148aeaa.tar.gz \
    e7c512469a207444103ead88a8992a7077173e21771623845d4567f8128b5dc1
  get Vulkan-Headers-1.4.309.tar.gz https://github.com/KhronosGroup/Vulkan-Headers/archive/refs/tags/v1.4.309.tar.gz \
    437925ada160d86ed763d29dcb9318c1bb0d024d7deaf77bc7c170b8eb6b6f10
)
(
  cd "$src"
  find . -type f -print0 | sort -z | xargs -0 sha256sum > "$stage/checksums"
  mv "$stage/checksums" SHA256SUMS
)
tar -C "$stage" -cf "$out/sparkvm-source.tar" sparkvm-source
(cd "$out" && sha256sum sparkvm-source.tar > sparkvm-source.tar.sha256)
