# SparkVM

Powered by [unkernel](https://github.com/pithings/unkernel) by Pooya Parsa.
The [flintvm](https://flintvm.buildwithcode.io/) project inspired the interface
and fork-and-restore workflow. SparkVM's original code is licensed under
[Apache-2.0](LICENSE). See [NOTICE](NOTICE), [upstream credits and sources](THIRD_PARTY.md)
and `sparkvm licenses` for the separate licenses of bundled components.

[Download corresponding source](https://github.com/codyde/sparkvm/releases/download/v0.3.0/sparkvm-source.tar)
· [Arch guest sources](https://github.com/codyde/sparkvm/releases/download/v0.3.0/arch-source.tar)
· [Source guide](packaging/SOURCES.md)

For releases, set `ARCH_SOURCE_DIR` to the reviewed `arch-source/` directory
for the exact Arch inventory, then run `bash scripts/package-source.sh /path/to/output` on Linux
from a clean, committed tree with the release disk built. This requires
Python 3.11+, debugfs, Git, Cargo, curl and GNU tar. Upload both tars and
checksums alongside the executable. Refresh `guest/*-packages.*` from
the disks and review upstream pins when updating the guests or runtime.

One Rust executable serves a browser-based ARM64 Linux workspace and connects an OpenSSH client to the running guest. The browser runs the kernel and guest programs. The server delivers the UI and disk, relays SSH over WebSockets, and forwards outbound TCP traffic.

Open [SparkVM](https://sparkvm.up.railway.app/play/), click **Enable SSH**, then run `sparkvm ssh <machine-id>`. With a machine ID the CLI defaults to this hosted instance. Without an ID it connects locally.

## Install

On Linux x86-64 with glibc, install the latest [release](https://github.com/codyde/sparkvm/releases/latest):

```sh
curl -fsSL https://sparkvm.up.railway.app/install.sh | sh
```

The installer verifies SHA-256 and runs `sparkvm --version` before replacing
`~/.local/bin/sparkvm`. Follow its PATH instructions if prompted. Run it again
to update, or use `make install` below for a native build.

## Local

The server prints a URL when it starts:

```sh
sparkvm run
```

Open **http://127.0.0.1:8624/** in current desktop Chromium. The terminal boots automatically. Click **Open workspace** to expand the same guest, or use `/play/` directly. Click **Enable SSH**. In another terminal:

```sh
sparkvm ssh
```

Compare the SHA256 fingerprint in both windows and approve the key in the VM tab. `sparkvm ssh` uses the only SSH-enabled VM on the default local server. For multiple machines or a non-default port, copy the command displayed by the browser. For example:

```sh
sparkvm ssh --server http://127.0.0.1:8624 <machine-id> 'cd /work && python3 -V'
sparkvm ssh --server http://127.0.0.1:9000 <machine-id>
```

Use `sparkvm run --port 9000` to change the port. Local mode binds to IPv4 loopback; open the literal address printed at startup. SSH clients need `ssh` and `ssh-keygen` in PATH. SparkVM creates its own Ed25519 identity under `~/.config/sparkvm/` or accepts `-i PATH`. The private key stays on the CLI machine.

## Railway

Deploy this directory as a single service using `Dockerfile` and `railway.toml`. Generate an HTTPS domain for the service in Railway Networking. The container uses `PORT` and `RAILWAY_PUBLIC_DOMAIN`; for a custom domain set `SPARKVM_ORIGIN=https://your.domain`. Make sure the deployed service has a domain before starting it. Health check: `/health`. Leave the service at **one replica** because live registrations are in memory. No TCP proxy, shared SSH key, volume or database is required.

```sh
railway login
railway link
railway up --detach -m "Deploy SparkVM"
```

Visit `https://your.domain/play/`, enable SSH and copy the command. On the machine that needs shell access:

```sh
sparkvm ssh --server https://your.domain <machine-id>
sparkvm ssh --server https://your.domain <machine-id> 'uname -m'
```

`SPARKVM_SERVER` sets the CLI server instead of `--server`. Only loopback permits plain HTTP. With another host, terminate TLS at a reverse proxy forwarding HTTP Range and WebSocket upgrade requests to `sparkvm run --origin https://your.domain --port 8080`.

## Session model

- Ubuntu 24.04 LTS starts automatically. Pick Debian 13, Alpine 3.22 or Arch Linux ARM in the terminal toolbar to start or revisit a VM. **New machine** always creates a fresh VM. Forks and snapshots keep the original distribution.
- Arch is a rolling ARM64 environment with `pacman`, HTTPS core and extra mirrors, and Arch Linux ARM package signature verification. Use `pacman -Q` to list installed packages.
- Each ARM64 guest has 1 GiB of virtual RAM, Bash, Git, Python 3, curl and OpenSSH. Ubuntu and Debian use glibc (`apt update` before installing packages); Alpine uses musl and `apk`. [unkernel](https://github.com/pithings/unkernel) runs Linux in WebAssembly and emulates ARM64 userspace. Guest filesystem changes are private to each browser worker.
- The site is public when deployed. Visitors start their own machines; no public list of VMs exists. On **Enable SSH** the worker registers a random temporary ID. The first approved public key receives root access for that registration; a different key is rejected. Disconnect and re-enable to change keys. SSH terminates in the guest. The CLI pins the host key supplied by the browser over the trusted server connection.
- Keep the tab open and running. Browser suspension, closing the tab, a server restart or connection loss can interrupt SSH. Use **Snapshot** to save state to IndexedDB before closing. Opening a snapshot or fork requires a new SSH registration. Snapshots stay on the original browser origin and may depend on the exact image and kernel build.
- DNS returns public IPv4 addresses. Local servers support public TCP; hosted servers allow ports 80 and 443 plus any additional ports set in `SPARKVM_TCP_PORTS` (e.g. `8080,8443`). All modes block private and special-use networks and SMTP ports 25, 465 and 587. General UDP, IPv6 and ICMP ping are unavailable. The relay has a two-minute idle timeout and is shared by visitors, with 512 operations at once. On Railway each visitor address (an IPv6 /64 counts as one) gets up to 32 at once and 2 GiB an hour. Behind another reverse proxy, set `SPARKVM_CLIENT_IP_HEADER` to a header that proxy always overwrites with the visitor's address, such as `x-real-ip`; without it only the shared limit applies. These limits reduce abuse; anyone who can open the site can still use the relay.

## Build and verify

For a Linux x86-64 container image:

```sh
docker build -t sparkvm .
```

For a native executable, use recent Rust with rustup, Docker BuildKit with ARM64 emulation for packaging the guest disks, Make, Node 24+ and npm:

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.126 --locked
make install
```

The build embeds `ui/dist` and `guest/*.ext4.gz` in `target/release/sparkvm`. Add `~/.local/bin` to PATH. Only the binary is needed on other compatible machines. The server decompresses each distribution on first use. See `ui/package-lock.json` and `Cargo.lock` for dependencies; the Linux kernel and guest packages carry their respective upstream licenses.

With `sparkvm run` active, run `CHROMIUM=/usr/bin/chromium make test`. Set `URL=https://your.domain` to test a hosted deployment instead. The browser test generates an isolated temporary identity, checks the fingerprint, runs Python through SSH, reads its file in the browser and tests reconnect and disconnect.
