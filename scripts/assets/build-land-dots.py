"""把 Natural Earth 的陆地轮廓做成点阵，写进 src/lib/recap/landMask.ts。

用法：python -I scripts/assets/build-land-dots.py <land-50m.json>
输入是 npm 包 world-atlas 2.0.2 里的 land-50m.json（TopoJSON，Natural Earth 公有领域数据），只在生成时用，不进依赖。
"""
import json
import sys
from pathlib import Path

import numpy as np
import shapely
from shapely import make_valid
from shapely.affinity import translate
from shapely.geometry import Polygon

DEGREES = 0.5
NORTH, SOUTH = 81, -57
COLUMNS, ROWS = int(360 / DEGREES), int((NORTH - SOUTH) / DEGREES)
SAMPLES = 4
ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
TARGET = Path(__file__).resolve().parents[2] / 'src/lib/recap/landMask.ts'


def polygons(path):
    topo = json.loads(Path(path).read_text(encoding='utf-8'))
    scale, origin = np.array(topo['transform']['scale']), np.array(topo['transform']['translate'])
    arcs = [np.cumsum(np.array(arc), axis=0) * scale + origin for arc in topo['arcs']]

    def ring(indexes):
        parts = [arcs[i] if i >= 0 else arcs[~i][::-1] for i in indexes]
        points = np.concatenate([parts[0], *(part[1:] for part in parts[1:])])
        # 轮廓跨过 180° 经线时经度会从 180 跳到 -180：接着往外数，不让它横穿整张图折回来。
        points[:, 0] = np.unwrap(points[:, 0], period=360)
        return points

    for shape in topo['objects']['land']['geometries']:
        for rings in shape['arcs']:
            outer, *holes = [ring(r) for r in rings]
            shape = make_valid(Polygon(outer, holes))
            yield from (translate(shape, turn) for turn in (-360, 0, 360))


def raster(path):
    """一格里取 4×4 个点，过半在陆地上才算陆地。"""
    offset = (np.arange(COLUMNS * SAMPLES) + 0.5) / SAMPLES * DEGREES
    lon, lat = -180 + offset, NORTH - offset[:ROWS * SAMPLES]
    hit = np.zeros((ROWS * SAMPLES, COLUMNS * SAMPLES), bool)
    for shape in polygons(path):
        if shape.is_empty:
            continue
        west, south, east, north = shape.bounds
        xs, ys = np.where((lon >= west) & (lon <= east))[0], np.where((lat >= south) & (lat <= north))[0]
        if not len(xs) or not len(ys):
            continue
        shapely.prepare(shape)
        gx, gy = np.meshgrid(lon[xs], lat[ys])
        hit[np.ix_(ys, xs)] |= shapely.contains_xy(shape, gx, gy)
    return hit.reshape(ROWS, SAMPLES, COLUMNS, SAMPLES).sum(axis=(1, 3)) * 2 >= SAMPLES * SAMPLES


def encode(mask):
    """海、陆交替的游程（从海开始），每个数 5 位一组，高位在前，后面还有就加 32。"""
    flat = mask.ravel().astype(int)
    edges = np.flatnonzero(np.diff(np.concatenate([[0], flat])))
    runs = np.diff(np.concatenate([[0], edges, [len(flat)]]))
    out = []
    for run in map(int, runs):
        groups = [run & 31]
        while run := run >> 5:
            groups.append(run & 31 | 32)
        out.extend(ALPHABET[g] for g in reversed(groups))
    return ''.join(out)


mask = raster(sys.argv[1])
text = encode(mask)
lines = '\n'.join(f"  '{text[i:i + 140]}'," for i in range(0, len(text), 140))
TARGET.write_text(
    '/* 由 scripts/assets/build-land-dots.py 生成，不要手改。陆地轮廓来自 Natural Earth（公有领域）。\n'
    f' * {DEGREES}° 一格，从 180°W、{NORTH}°N 起一行行往南；海陆交替的游程，每个数 5 位一组。 */\n'
    f'export const MASK_COLUMNS = {COLUMNS};\nexport const MASK_ROWS = {ROWS};\n'
    f'export const MASK_RUNS = [\n{lines}\n].join(\'\');\n', encoding='utf-8', newline='\r\n')
print(f'{mask.sum()} 格陆地，{len(text)} 字节')
