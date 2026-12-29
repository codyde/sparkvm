# SparkVM: upstream projects and licenses

Apache-2.0 covers SparkVM's own work: the Rust CLI and relay, browser VM
manager, terminal integration, guest setup and website. See LICENSE and NOTICE.
The credits below distinguish design inspiration from code we redistribute.

## Design lineage

The interface and snapshot/fork workflow draw on flintvm (https://flintvm.buildwithcode.io/).
Its native VMM descends from ignition and libkrun. Those VMM crates are not
the runtime in SparkVM.

## Runtime and guest

- **unkernel** by Pooya Parsa, version 0.3.0-261211-8c60aa6, distributed via npm.
  Source, patches and build scripts:
  https://github.com/pithings/unkernel/tree/8c60aa603a3e57e385b2abc7217702faf9a6cf81
  The JavaScript SDK is MIT. The package declares MIT AND GPL-2.0-only.
  It supplies the Linux 7.3.8 kernel built for WebAssembly, ARM64 emulator,
  BusyBox-based initramfs and graphics assets. The Linux patches build on
  Joel Severin's https://github.com/joelseverin/linux-wasm. See upstream's
  LICENSE, LICENSE-MIT and THIRD-PARTY.md reproduced in the built notices
  for the component-specific terms, including GPL-2.0-or-later code.
  Relative links in that upstream document refer to the revision above.
- **Ubuntu 24.04 LTS ARM64**: the default guest is a modified Ubuntu-based
  filesystem, not an official Canonical image. See /usr/share/doc,
  /usr/share/common-licenses and /usr/share/sparkvm/ubuntu-packages.tsv.
  Package sources: https://archive.ubuntu.com/ubuntu/
- **Arch Linux ARM** (rolling): a custom guest assembled from signed
  packages. See `/usr/share/sparkvm/arch-packages.txt`, `/usr/share/licenses/`,
  https://github.com/archlinuxarm/PKGBUILDs and https://gitlab.archlinux.org/archlinux/packaging/packages.
  Additional source archive: https://github.com/codyde/sparkvm/releases/download/v0.3.0/arch-source.tar
- **Alpine Linux 3.22 ARM64**: /usr/share/sparkvm/alpine-packages.tsv
  lists package versions, origins, aports commits and license identifiers.
  Sources: https://github.com/alpinelinux/aports and https://distfiles.alpinelinux.org/
- The distribution marks identify the guest systems. Icons via Simple Icons
  (https://simpleicons.org/); trademarks belong to their respective owners.
- **Debian 13 ARM64**: the Dockerfile builds a custom disk from debian:trixie-slim
  using guest/build.sh and guest/kw-init. The packages keep their own licenses.
  In the guest see /usr/share/doc/*/copyright, /usr/share/common-licenses/
  and /usr/share/sparkvm/debian-packages.tsv (binary name and version, source
  name and version). Source indexes: https://sources.debian.org/ and
  https://snapshot.debian.org/package/.

## Browser and native components

- xterm.js, FitAddon and SerializeAddon (MIT): https://github.com/xtermjs/xterm.js
- idb-keyval by Jake Archibald (Apache-2.0): https://github.com/jakearchibald/idb-keyval
- Lucide (ISC) and Feather portions (MIT): https://lucide.dev/
- Inter and JetBrains Mono via Fontsource (SIL OFL 1.1):
  https://github.com/rsms/inter and https://github.com/JetBrains/JetBrainsMono
- Rust dependencies: see Cargo.lock, ui/Cargo.lock and
  third_party/licenses/rust-dependencies.txt. The host's ssh and ssh-keygen
  executables are invoked externally. Each guest runs its own OpenSSH server.

## Distribution

SparkVM 0.3.0 source bundle (including guest and runtime sources):
https://github.com/codyde/sparkvm/releases/download/v0.3.0/sparkvm-source.tar
See packaging/SOURCES.md for extraction and build instructions.

After changing Cargo dependencies run `python3 scripts/rust-notices.py`.
The UI build collects npm notices from the installed packages. The resulting
licenses.txt is embedded in the binary and served at /licenses.txt.

For each distributed build, retain and provide matching corresponding source
for copyleft components alongside the downloads, including the exact upstream
sources, patches, configuration and scripts needed to rebuild them. This
includes the browser-delivered WASM and the guest disk, not just the CLI.
The upstream links and package inventory are provenance, not a source archive.
