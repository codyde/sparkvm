FROM alpine:3.22 AS guest
COPY guest/build.sh guest/kw-init /build/
RUN sh /build/build.sh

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
RUN npm run --prefix ui build
COPY Cargo.* build.rs ./
COPY src src
COPY --from=guest /build/spark.ext4.gz guest/
RUN cargo build --locked --release

FROM debian:bookworm-slim
COPY --from=builder /src/target/release/sparkvm /usr/local/bin/sparkvm
USER 65534:65534
ENTRYPOINT ["/usr/local/bin/sparkvm"]
CMD ["run"]
