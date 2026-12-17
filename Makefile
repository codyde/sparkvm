.PHONY: build ui install test

DISKS = guest/spark.ext4.gz guest/ubuntu.ext4.gz guest/alpine.ext4.gz guest/arch.ext4.gz

build: ui $(DISKS)
	cargo build --locked --release

$(DISKS) &: guest/build.sh guest/arch.sh guest/kw-init Dockerfile
	docker build --target guest --output type=local,dest=guest .

ui:
	npm ci --prefix ui
	npm run --prefix ui build

install: build
	install -Dm755 target/release/sparkvm "$(HOME)/.local/bin/sparkvm"

test:
	cd ui && node hero.test.mjs
	cd ui && node distros.test.mjs
	cd ui && node tests.mjs
