# SparkVM 0.3.0 corresponding source

Verify with `sha256sum -c SHA256SUMS` inside the extracted directory. `REVISION`
identifies the SparkVM checkout. The tar is uncompressed because the large
source packages inside are already compressed.

Download **both** `sparkvm-source.tar` and `arch-source.tar` from the same
release. Extract each and run `sha256sum -c SHA256SUMS` in both directories.
The Arch archive is separate to keep each asset below GitHub's size limit.

- `arch-source/arch-packages.txt` lists the packages from the Arch disk.
  `packages.tsv` maps binary, version, base package, license and package SHA-256.
  See `sources/<base>/ORIGIN` for the Arch Linux ARM packaging revision or
  Arch Linux packaging tag, alongside the PKGBUILD, patches and upstream
  sources. Build in a clean Arch Linux ARM environment with base-devel,
  `makepkg -As` and the indicated build dependencies. VCS recipes fetch Git
  metadata and submodules; the included source snapshots and release tarballs
  are for the indicated versions, not Git mirrors. For offline editing,
  unpack these in `src/` using the PKGBUILD directory names, apply included
  backports in recipe order instead of `git cherry-pick` and use the
  `pacman-54d9411` snapshot for the patched pacman revision. The Python
  patch is also available by its commit ID in PKGBUILD; GitHub patch
  formatting can change. `guest/arch.sh` assembles the image using signed
  packages from rolling mirrors; compare inventories after rebuilding.

- `sparkvm/` contains the host and web source, lockfiles, licenses, Dockerfile
  and guest configuration. Follow its README for build prerequisites and run
  `make build` there. Normal builds fetch toolchains and package dependencies.
- `ubuntu-packages.tsv` and `ubuntu/` follow the Debian layout below,
  using Ubuntu 24.04 LTS sources and the Dockerfile's `ubuntu` stage.
- `alpine-packages.tsv` identifies Alpine packages by version, origin,
  aports commit and license. `alpine/` contains the corresponding APKBUILDs,
  patches and distfiles. On Alpine 3.22 aarch64 use `abuild -r` with SRCDEST
  pointing to the extracted package directory for each recipe.
- `debian-packages.tsv` records binary package/version and Debian source
  package/version for each installed package. `debian/` contains the `.dsc`,
  original sources and Debian changes. From a package directory run
  `dpkg-source -x *.dsc`, then `dpkg-buildpackage -b -uc -us` in the extracted
  tree with its build dependencies on ARM64. The disk uses Debian trixie-slim,
  `sparkvm/guest/build.sh` and `sparkvm/guest/kw-init`. Debian mirrors change;
  use the manifest for exact versions rather than assuming a new build matches.
- `runtime/unkernel-8c60aa6.tar.gz` includes unkernel's source, licenses,
  patches, kernel configuration and build scripts. Extract it and see the
  upstream README and `setup.sh`. `kernel/build.sh` uses Linux 7.3.8
  (`runtime/linux-7.3.8.tar.xz`) and the patches in `kernel/patches/linux`.
- `runtime/busybox-1.37.0.tar.bz2` and `runtime/aports-b52cea3.tar.gz`
  correspond to the static Alpine 3.24 BusyBox 1.37.0-r32 in the initramfs.
  Use the latter's `main/busybox/APKBUILD`, patches and config with Alpine
  `abuild` on aarch64. See unkernel's `guest/base/pins.sh` and `build.sh`.
- The graphics modules use the included virglrenderer and Vulkan headers,
  unkernel's `gl/patches`, `gl/wasm`, `vk/icd` and `vk/naga` trees, and
  `runtime/naga-vendor` (the translator's locked Rust dependencies).
