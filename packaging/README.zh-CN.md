# packaging/

[English](README.md)

把这个仓库变成可安装产物所需的一切，针对打包配置不在 `src-tauri/tauri.conf.json` 里的那些平台。

| 路径 | 是什么 | 指南 |
|---|---|---|
| `arch/PKGBUILD`、`arch/.SRCINFO` | [`zeppbridge-git` 的 AUR 配方](https://aur.archlinux.org/packages/zeppbridge-git)，面向 Arch x86_64，跟踪上游 `main`。 | [Linux 指南](../docs/guides/linux.zh-CN.md#arch-linux) |
| `arch/build-local.sh` | 快照当前工作区源码（含未提交修改），在独立缓存中调用 `makepkg`，产物写入 `release-arch/`。 | |
| `arch/publish-aur.sh` | 构建 `zeppbridge-git`，重新生成 `.SRCINFO`，预览 AUR 提交。加 `--push` 发布。 | |
| `flatpak/com.zeppbridge.app.yml` | Flatpak 清单 | [docs/guides/linux.zh-CN.md](../docs/guides/linux.zh-CN.md) |
| `flatpak/com.zeppbridge.app.desktop` | 桌面入口。Flatpak 要求文件名是 `$FLATPAK_ID.desktop`，所以放在这里而不是生成。 | |
| `flatpak/com.zeppbridge.app.metainfo.xml` | AppStream 元数据。没有它，应用在 GNOME 软件里装上后是个没名字的条目。 | |
| `flatpak/build-flatpak.sh` | 为当前用户构建并安装。需要 `flatpak`、`flatpak-builder` 和 `elfutils`；Rust 和 Node 来自 SDK 扩展。 | |
| `docker/Dockerfile` | 无界面运行时：`zeppbridge-cli` + `zeppbridge-mcp`，没有 GUI。 | [docs/guides/docker.zh-CN.md](../docs/guides/docker.zh-CN.md) |
| `docker/Dockerfile.build` | 固定版本的 Linux 工具链，用于可复现的 deb/rpm/AppImage 构建。 | |
| `docker/docker-compose.yml` | 一次性的 `sync` / `status` / `mcp` 服务，全部放在 profile 后面。 | |
| `docker/entrypoint.sh` | 把真正会发生的两种失败——卷不可写、没连账号——变成能照着做的提示。 | |

Windows（NSIS、MSI）和 macOS（app、dmg）在 `src-tauri/tauri.conf.json` 里配置，由
`.github/workflows/ci.yml` 构建；这个目录里的东西都不参与。

Linux 的 `deb` 和 `rpm` 依赖清单也在 `tauri.conf.json` 的 `bundle.linux` 下——它们是 Tauri
配置，不是单独的清单。Arch 本地源码构建与上游构建的区别见 [Linux 打包说明](../docs/development/linux-packaging.md#arch-linux)。

`zeppbridge-git` 的 AUR 发布当前由 [@Jax-Tsai-zero](https://github.com/Jax-Tsai-zero) 提供支持；
需要 AUR 共同维护权限的成员请联系其提供 AUR 用户名。使用 `publish-aur.sh --push` 发布前需配好 AUR SSH 公钥与 Git 提交身份。

## CI

完整 CI 流程会校验桌面入口和 AppStream 元数据，并构建和冒烟测试无界面镜像。
发布标签、手动触发和向 `main` 推送打包相关变更时会构建 Flatpak 安装包。
Arch x86_64 原生包已完成构建验证。
