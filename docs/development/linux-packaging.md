# Linux packaging notes

For maintainers and people building ZeppBridge themselves. The user guide is
[Linux](../guides/linux.md).

## Building from source

```bash
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev \
  libayatana-appindicator3-dev librsvg2-dev libdbus-1-dev libxdo-dev patchelf \
  rpm xdg-utils
npm ci
npm run tauri build -- \
  --config src-tauri/tauri.linux.conf.json \
  --bundles deb,rpm,appimage
```

`--config src-tauri/tauri.linux.conf.json` turns off updater artifacts. The base
config enables them for Windows and macOS, and that switch is global — with it
on, the bundler looks for the release signing key and stops with *"A public key
has been found, but no private key"*. Linux builds deliberately produce no
updater artifacts, since in-app updating is off there.

Three of those are easy to miss, and none is on Tauri's own prerequisites list:

- `libdbus-1-dev` — the Secret Service credential backend links libdbus. At
  runtime this is `libdbus-1-3`, which the deb and rpm both declare.
- `rpm` — the rpm bundler shells out to `rpmbuild`.
- `xdg-utils` — the AppImage bundler copies `/usr/bin/xdg-open` into the image.
  Missing it fails *after* the deb and rpm have already been written, which
  makes it look like an AppImage-specific bug rather than a missing package.

## AppImage packaging on rolling distributions

On rolling distributions such as Arch, the build above can compile the executable
and produce the deb and rpm, then fail while packaging the AppImage (linuxdeploy). To retry only packaging the existing executable with detailed output:

```bash
npm run tauri -- bundle --config src-tauri/tauri.linux.conf.json --bundles appimage --verbose
```

Two separate incompatibilities were reproduced:

- The bundler's older `strip` rejected `.relr.dyn` with an unknown section type
  `0x13`. Prefixing the packaging command with `NO_STRIP=true` skips that step.
- After skipping stripping, the GTK packaging plugin failed to copy
  `/usr/lib/gdk-pixbuf-2.0/2.10.0`. The installed `gdk-pixbuf2` 2.44.8 uses
  Glycin and has no external loader directory at that path.

`NO_STRIP=true` only bypasses the first failure; it does not fix the GTK plugin's
loader-directory assumption. These are packaging failures, so for native testing
run `src-tauri/target/release/zeppbridge` directly. To omit AppImage packaging,
build with `--bundles deb,rpm`; those packages are not installable with Arch's
`pacman`. The deb/rpm-only packaging command completed successfully in this
Arch environment.

For a distributable AppImage, use the existing Debian Bookworm toolchain
container and compile and package in that same environment. Keep its dependencies
and Cargo output separate from the host's `node_modules` and target directory:

```bash
docker build -f packaging/docker/Dockerfile.build -t zeppbridge-build .
docker run --rm -v "$PWD:/src" \
  -v zeppbridge-bookworm-node-modules:/src/node_modules \
  -v zeppbridge-bookworm-target:/build-target \
  -e CARGO_TARGET_DIR=/build-target -w /src zeppbridge-build \
  bash -c 'npm ci && npm run tauri build -- \
    --config src-tauri/tauri.linux.conf.json --bundles deb,rpm,appimage'
```

Container packages are written to `/build-target/release/bundle` in the
`zeppbridge-bookworm-target` named volume, rather than the host's
`src-tauri/target` directory.



## Flatpak

```bash
./packaging/flatpak/build-flatpak.sh            # build and install for your user
./packaging/flatpak/build-flatpak.sh --bundle   # also write release/ZeppBridge-<version>-Linux-x64.flatpak
```

The script needs `flatpak`, `flatpak-builder` and `elfutils` (`eu-strip`) on the
host. Rust and Node come from Flatpak SDK extensions; everything is `--user`.
Full CI runs validate Flatpak metadata. Release tags, manual runs, and pushes
to `main` that change packaging inputs build the bundle.

## Arch Linux

`packaging/arch/PKGBUILD` builds a native x86_64 `zeppbridge-git` package with
the desktop app, `zeppbridge-cli` and `zeppbridge-mcp`. It uses system libraries
and does not pass through AppImage packaging. For installation, see [`zeppbridge-git` on the AUR](https://aur.archlinux.org/packages/zeppbridge-git)
and the [Linux guide](../guides/linux.md#arch-linux). The repository includes
`packaging/arch/publish-aur.sh` for maintainers publishing recipe changes.

To package the current working tree (including uncommitted fixes), run `nvm use && ./packaging/arch/build-local.sh` from the repository root (extra args are forwarded to `makepkg`, e.g. `--syncdeps`, `--install`). It snapshots source into `${XDG_CACHE_HOME:-$HOME/.cache}/zeppbridge/arch` and writes packages to `release-arch/` — install an exact filename rather than a wildcard when older builds exist.

To build committed upstream `main` instead, run `makepkg -si` inside `packaging/arch` (x86_64 only).


## Rendering policy

The Linux rendering compatibility policy is implemented in `src-tauri/src/linux_rendering.rs` (inspired by [Clash Verge Rev's Linux workarounds](https://github.com/clash-verge-rev/clash-verge-rev/blob/main/src-tauri/src/utils/linux/workarounds.rs)). Explicit env overrides always win; when either disabling variable is nonzero, theme/language changes skip native View Transition snapshots, and ZeppBridge never forces `GDK_BACKEND`.

Empirical notes behind those rules:

- **niri + NVIDIA exception**: native Wayland on niri keeps WebKit's default DMABUF path. On a local RTX 5070 Ti / NVIDIA 615.78.08 / WebKitGTK 2.54.2 system, an isolated scrolling probe ran at ~26 FPS with DMABUF disabled vs 61 FPS with default DMABUF (`GDK_BACKEND=x11` still takes the NVIDIA fallback).
- **AMD / Wayland View Transition guard**: on an Arch Linux / AMD / Wayland machine with WebKitGTK 2.54.1, forcing DMABUF off triggered a `graphicsLayerFactory()` abort during View Transitions while default DMABUF succeeded — supporting both keeping overrides available and skipping View Transitions when DMABUF/compositing is disabled.


## AppImage and bundled graphics libraries

**The AppImage specifically still will not open.** [Issue #32][issue-32]
records a Flatpak startup fixed by disabling DMABUF in 2.1.0, while the CI-built
AppImage still failed. Its bundled Wayland libraries were another compatibility
problem: the AppImage shipped `libwayland-client.so.0`,
`libwayland-cursor.so.0`, `libwayland-egl.so.1` and `libwayland-server.so.0`,
which the packaging now removes so the host copies are used. The compositing
fallback above is kept for exactly that condition: an AppDir that still carries
`libEGL`, `libGL`, `libgbm`, `libdrm`, `libwayland` or `libva` keeps it, and a
release AppImage that uses the host graphics stack does not.

Keeping the accelerated path matters on a high-DPI screen. On one Arch Linux /
AMD / Wayland machine with a 2880x1800 120 Hz panel, the same wheel-scroll
gesture over the Overview cost the WebKit web process 5.9 s of CPU per 6.1 s of
scrolling with compositing off, against 1.9 s with it on (GPU busy 11% → 31%);
at rest the same comparison was 56% of a core against 2%. That is a rendering
probe on one machine, not a frame-rate guarantee — but it is why the fallback is
now tied to the condition that caused it instead of to every AppImage.


## Flathub

Not submitted. The manifest at `packaging/flatpak/com.zeppbridge.app.yml` builds
with network access, which Flathub does not allow. Getting there needs:

1. `cargo-sources.json` and `node-sources.json` generated with
   [flatpak-builder-tools](https://github.com/flatpak/flatpak-builder-tools), so
   every dependency is a declared source.
2. `--share=network` dropped from `build-args`.
3. At least one hosted screenshot in the AppStream metadata — the repository has
   none, and the `<screenshots>` element is deliberately absent rather than
   pointing at a URL that would 404.

Those two generated files would be large and would go stale on every dependency
bump, so they are not committed for a submission that has not been made.

[issue-32]: https://github.com/lingcang728/ZeppBridge/issues/32
