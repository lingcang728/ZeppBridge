"""把统一风格的实物原图和动作剪影原图做成界面用的资源。

实物：裁掉透明边、统一留白、缩到显示尺寸的两倍、存成透明 WebP（单张 ≤ 20 KB）。
剪影：黑白图描成单色 path，写进 src/lib/strength/poses.ts，由 currentColor 上色。

原图不进仓库；重新生成时把两个目录当参数传进来。

用法：python scripts/assets/build-object-art.py --objects <原图目录> --poses <剪影目录> [<剪影目录> ...]
"""

import argparse
import re
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OBJECTS_OUT = ROOT / "src" / "assets" / "objects"
POSES_OUT = ROOT / "src" / "lib" / "strength" / "poses.ts"

OBJECT_SIDE = 320
# 这几类在界面上最大只显示 84px，两倍就够，不必和 104px 以上的图用同一个尺寸。
SMALL_SIDE = 192
SMALL = re.compile(r"^(sport-|body-|set-|data-|import-|move-|zepp-|log-(week|race|unwell|travel)$)")
OBJECT_LIMIT = 20 * 1024
POSE_VIEW = 512


def build_object(source: Path) -> int:
    image = Image.open(source).convert("RGBA")
    box = image.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox()
    image = image.crop(box)
    shown = SMALL_SIDE if SMALL.match(source.stem) else OBJECT_SIDE
    side = round(max(image.size) * 1.04)
    canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    canvas.alpha_composite(image, ((side - image.width) // 2, (side - image.height) // 2))
    # 预乘再缩：不然透明处的底色会渗进边缘，深色主题上出现一圈亮边。
    pixels = np.asarray(canvas, dtype=np.float32) / 255
    pixels = np.dstack([pixels[..., :3] * pixels[..., 3:], pixels[..., 3]])
    bands = [
        Image.fromarray(pixels[..., i]).resize((shown, shown), Image.LANCZOS)
        for i in range(4)
    ]
    small = np.clip(np.dstack([np.asarray(b) for b in bands]), 0, 1)
    alpha = small[..., 3:]
    small[..., :3] = np.where(alpha > 1e-3, small[..., :3] / np.maximum(alpha, 1e-3), 0)
    result = Image.fromarray((np.clip(small, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")
    target = OBJECTS_OUT / f"{source.stem}.webp"
    # 羽毛这类细碎边缘的大头在透明通道里：颜色压到底还放不下，再降透明通道的质量。
    for quality, alpha_quality in ((86, 90), (80, 90), (74, 90), (68, 90), (62, 90), (56, 90), (62, 60), (56, 40), (50, 20)):
        result.save(target, "WEBP", quality=quality, method=6, alpha_quality=alpha_quality)
        if target.stat().st_size <= OBJECT_LIMIT:
            break
    else:
        raise SystemExit(f"{source.name} 压不到 {OBJECT_LIMIT} 字节")
    return target.stat().st_size


def drop_components(mask: np.ndarray, below: float) -> np.ndarray:
    """去掉整块都在画面下方的连通块（个别剪影多画了一张凳子）。"""
    height, width = mask.shape
    seen = np.zeros_like(mask)
    kept = mask.copy()
    for y0, x0 in zip(*np.nonzero(mask)):
        if seen[y0, x0]:
            continue
        stack, cells = [(y0, x0)], []
        seen[y0, x0] = True
        while stack:
            y, x = stack.pop()
            cells.append((y, x))
            for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                if 0 <= ny < height and 0 <= nx < width and mask[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    stack.append((ny, nx))
        ys, xs = zip(*cells)
        if min(ys) > below * height and max(xs) - min(xs) > 0.05 * width:
            kept[list(ys), list(xs)] = False
    return kept


def build_pose(source: Path) -> str:
    import vtracer

    image = Image.open(source).convert("L")
    if source.stem == "pose-russian-twist":
        mask = drop_components(np.asarray(image) < 128, 0.6)
        image = Image.fromarray(np.where(mask, 0, 255).astype(np.uint8))
    ink = image.point(lambda v: 255 if v < 128 else 0)
    image = image.crop(ink.getbbox())
    side = round(max(image.size) * 1.04)
    canvas = Image.new("L", (side, side), 255)
    # 站着、躺着的动作都落在同一条底线上，排成一列时不会忽高忽低。
    canvas.paste(image, ((side - image.width) // 2, side - image.height - round(side * 0.02)))
    canvas = canvas.resize((POSE_VIEW, POSE_VIEW), Image.LANCZOS).point(lambda v: 0 if v < 128 else 255)
    config = vtracer.Config(
        clustering="binary", mode="spline", filter_speckle=6, corner_threshold=60,
        length_threshold=5.0, splice_threshold=45, path_precision=0,
    )
    text = vtracer.convert_pixels(canvas.convert("RGBA").tobytes(), POSE_VIEW, POSE_VIEW, config)
    shapes = re.findall(r'<path d="([^"]+)" fill="#000000"(?! transform)', text)
    if not shapes or len(shapes) != text.count("<path"):
        raise SystemExit(f"{source.name} 描出来的路径和预期不一样")
    return "".join(shapes)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--objects", type=Path)
    parser.add_argument("--poses", type=Path, nargs="*", default=[])
    args = parser.parse_args()

    if args.objects:
        OBJECTS_OUT.mkdir(parents=True, exist_ok=True)
        sizes = {p.stem: build_object(p) for p in sorted(args.objects.glob("*.png"))}
        print(f"实物 {len(sizes)} 张，共 {sum(sizes.values()) / 1024:.0f} KB，最大 {max(sizes.values()) / 1024:.1f} KB")

    files = sorted(p for folder in args.poses for p in folder.glob("pose-*.png"))
    if files:
        lines = [f"  '{p.stem.removeprefix('pose-')}': '{build_pose(p)}'," for p in files]
        body = (
            "/* 由 scripts/assets/build-object-art.py 生成，不要手改。动作剪影，单色，viewBox 0 0 512 512，fill-rule evenodd。 */\n"
            "export const POSE_PATHS = {\n" + "\n".join(lines) + "\n} as const;\n\n"
            "export type PoseId = keyof typeof POSE_PATHS;\n"
        )
        POSES_OUT.write_text(body, encoding="utf-8", newline="\n")
        print(f"剪影 {len(files)} 个，共 {len(body.encode()) / 1024:.0f} KB")


if __name__ == "__main__":
    main()
