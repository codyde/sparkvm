.PHONY: build ui install test

build: ui guest/spark.ext4.gz
	cargo build --locked --release

guest/spark.ext4.gz: guest/build.sh guest/kw-init Dockerfile
	docker build --target guest --output type=local,dest=guest .

ui:
	npm ci --prefix ui
	npm run --prefix ui build

install: build
	install -Dm755 target/release/sparkvm "$(HOME)/.local/bin/sparkvm"

test:
	cd ui && node hero.test.mjs
	cd ui && node tests.mjs
