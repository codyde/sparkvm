.PHONY: build ui install test

build: ui guest/spark.ext4.gz
	cargo build --locked --release

guest/spark.ext4.gz: guest/build.sh guest/kw-init
	docker run --rm -v "$(CURDIR)/guest:/build" alpine:3.22 sh /build/build.sh

ui:
	npm ci --prefix ui
	npm run --prefix ui build

install: build
	install -Dm755 target/release/sparkvm "$(HOME)/.local/bin/sparkvm"

test:
	cd ui && node tests.mjs
