FROM --platform=linux/arm64 debian:trixie-slim AS rootfs
COPY guest/build.sh /tmp/
RUN sh /tmp/build.sh
COPY --chmod=755 guest/kw-init /usr/local/sbin/kw-init

FROM debian:bookworm-slim AS disk
COPY --from=rootfs / /rootfs/
RUN mkfs.ext4 -q -F -m 0 -L kwroot -d /rootfs /disk.ext4 384M && gzip -1c /disk.ext4 >/spark.ext4.gz

FROM --platform=linux/arm64 ubuntu:24.04 AS ubuntu
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    bash ca-certificates curl git openssh-server python3 procps iproute2 \
 && rm -rf /var/lib/apt/lists/* /var/cache/apt/* /usr/share/man/*
RUN mkdir -p /usr/share/sparkvm \
 && dpkg-query -W -f='${binary:Package}\t${Version}\t${source:Package}\t${source:Version}\n' > /usr/share/sparkvm/ubuntu-packages.tsv \
 && sed -i 's|http://ports.ubuntu.com|https://ports.ubuntu.com|g' /etc/apt/sources.list.d/ubuntu.sources \
 && rm -f /etc/ssh/ssh_host_* && sed -i 's|^root:[^:]*:|root:*:|' /etc/shadow && echo sparkvm >/usr/lib/kw-distro
COPY --chmod=755 guest/kw-init /usr/local/sbin/kw-init

FROM --platform=linux/arm64 alpine:3.22 AS alpine
RUN apk add --no-cache bash ca-certificates curl git openssh python3 procps iproute2 util-linux
RUN mkdir -p /usr/share/sparkvm \
 && awk -F: '/^P:/{p=$2}/^V:/{v=$2}/^o:/{o=$2}/^L:/{l=substr($0,3)}/^c:/{print p"\t"v"\t"o"\t"$2"\t"l}' /lib/apk/db/installed > /usr/share/sparkvm/alpine-packages.tsv \
 && rm -f /etc/ssh/ssh_host_* && sed -i 's|^root:[^:]*:|root:*:|' /etc/shadow && echo sparkvm >/usr/lib/kw-distro
COPY --chmod=755 guest/kw-init /usr/local/sbin/kw-init

FROM debian:bookworm-slim AS extra-disks
COPY --from=ubuntu / /ubuntu/
COPY --from=alpine / /alpine/
RUN mkfs.ext4 -q -F -m 0 -L kwroot -d /ubuntu /ubuntu.ext4 512M \
 && mkfs.ext4 -q -F -m 0 -L kwroot -d /alpine /alpine.ext4 256M \
 && gzip -1 /ubuntu.ext4 /alpine.ext4

FROM archlinux:base AS arch
COPY guest/kw-init guest/arch.sh /
RUN bash /arch.sh

FROM scratch AS guest
COPY --from=arch /out/arch.ext4.gz /
COPY --from=disk /spark.ext4.gz /
COPY --from=extra-disks /ubuntu.ext4.gz /alpine.ext4.gz /

FROM node:24-bookworm-slim AS node
FROM rust:1.98.1-bookworm AS builder
WORKDIR /src
COPY --from=node /usr/local/ /usr/local/
RUN rustup target add wasm32-unknown-unknown
RUN curl -fsSL https://github.com/wasm-bindgen/wasm-bindgen/releases/download/0.2.126/wasm-bindgen-0.2.126-x86_64-unknown-linux-musl.tar.gz -o /tmp/bindgen.tgz \
 && echo "064948d58e2d6c0a745216477a639ba696216d6309aaa902939d1b865b1d869d  /tmp/bindgen.tgz" | sha256sum -c - \
 && tar -xzf /tmp/bindgen.tgz -C /usr/local/bin --strip-components=1 wasm-bindgen-0.2.126-x86_64-unknown-linux-musl/wasm-bindgen
COPY ui/package*.json ui/
RUN npm ci --prefix ui
COPY ui ui
COPY LICENSE NOTICE THIRD_PARTY.md ./
COPY third_party third_party
RUN npm run --prefix ui build
COPY Cargo.* build.rs ./
COPY src src
COPY --from=guest / guest/
RUN cargo build --locked --release

FROM debian:bookworm-slim
COPY --from=builder /src/target/release/sparkvm /usr/local/bin/sparkvm
USER 65534:65534
ENTRYPOINT ["/usr/local/bin/sparkvm"]
CMD ["run"]
