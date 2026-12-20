# 设备目录与图片（维护者用）

[`build-device-catalog.py`](build-device-catalog.py) 生成 `src/assets/devices/catalog.json`（被 `include_str!` 编进 Rust，别手改），
[`verify-device-assets.py`](verify-device-assets.py) 校验目录和图片。匹配规则与收录约定见
[设备目录参考](../../docs/reference/device-catalog.zh-CN.md)。

## 只改来源编号

```bash
python3 scripts/assets/build-device-catalog.py --catalog-only   # Windows: py -3
python3 scripts/assets/verify-device-assets.py
```

`--catalog-only` 按脚本里的编号表更新目录，保留现有图片、哈希和来源说明，只需要 Python 标准库。
设备来源匹配在刷新设备列表时运行，和健康记录的 `NORMALIZER_REVISION` 无关；旧缓存没存来源编号，刷新一次设备列表才生效。

## 校验器

`verify-device-assets.py` 需要 Pillow 和 OpenCV，目前未接进 CI，改图后手动跑。改了条目或图片计数需同步更新脚本顶部的 `EXPECTED_*` 常量（完整校验规则见脚本源码）。

## 重建图片

完整重建依赖仓库外的原始官网截图；`--extras-only` / `--refresh-official` 等模式见 `build-device-catalog.py --help`。手工处理过的 Amazfit Smart Scale 图直接沿用仓库内素材；`device-catalog-audit.json` / `.csv` 记录最初 48 张官网卡片的映射审计。
