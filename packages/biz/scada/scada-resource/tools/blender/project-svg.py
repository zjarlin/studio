#!/usr/bin/env python3
"""把 Blender 建模时记录的零件几何，按**等轴测投影**写成 SVG 立体线稿。

这是同一份几何的平行投影，不是照着重画：GLB 里每个圆柱/箱体/旋转体
都在等轴测视图里换成它真实的外轮廓 + 端面椭圆，按深度从远到近叠放。
所以 SVG 与 GLB 永远同源 —— 改模型，SVG 跟着变，不可能漂移。

用法：
  python3 tools/blender/project-svg.py <parts.json> <out.svg> [--width 170] [--max-elems 34]
"""
import json
import re
import math
import sys

STROKE = "#33475b"
ACCENT = "#4d8d9d"
F_TOP = "#f2f7fb"
F_LEFT = "#dfe9f1"
F_RIGHT = "#c8d8e4"
F_DARK = "#b7c9d8"

COS30 = math.sqrt(3) / 2
VIEW = (1.0, -1.0, 1.0)          # 相机位置方向（从物体指向相机）
MAX_BYTES = 4040


def fmt(v):
    return "%d" % round(v)


def proj(p):
    x, y, z = p
    return (x - y) * COS30, z + (x + y) * 0.5, x - y + z


def cross3(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0])


def norm3(v):
    n = math.sqrt(sum(q * q for q in v)) or 1
    return (v[0] / n, v[1] / n, v[2] / n)


def hull(points):
    pts = sorted(set((round(p[0], 5), round(p[1], 5)) for p in points))
    if len(pts) <= 2:
        return pts

    def cr(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lo = []
    for p in pts:
        while len(lo) >= 2 and cr(lo[-2], lo[-1], p) <= 0:
            lo.pop()
        lo.append(p)
    up = []
    for p in reversed(pts):
        while len(up) >= 2 and cr(up[-2], up[-1], p) <= 0:
            up.pop()
        up.append(p)
    return lo[:-1] + up[:-1]


def ring(c, axis, r, half, n=10):
    """垂直于 axis、位于 c±half 的两个圆周采样环。"""
    ax = norm3(axis)
    t = (1.0, 0.0, 0.0) if abs(ax[0]) < 0.9 else (0.0, 1.0, 0.0)
    ux = norm3(cross3(ax, t))
    uy = norm3(cross3(ax, ux))
    out = []
    for s in (-1, 1):
        base = tuple(c[i] + ax[i] * half * s for i in range(3))
        out.append([(base[0] + (ux[0] * math.cos(2 * math.pi * i / n) +
                                uy[0] * math.sin(2 * math.pi * i / n)) * r,
                     base[1] + (ux[1] * math.cos(2 * math.pi * i / n) +
                                uy[1] * math.sin(2 * math.pi * i / n)) * r,
                     base[2] + (ux[2] * math.cos(2 * math.pi * i / n) +
                                uy[2] * math.sin(2 * math.pi * i / n)) * r)
                    for i in range(n)])
    return out


# 只丢「螺栓」这一种零件，判据是名字以 _b<数字> 结尾（kit.flange/nozzle/bolts
# 统一用 `<父名>_b<i>` 命名）。
#
# 曾经的写法是子串匹配 `any(t in name for t in ("_b", "bolt"))`，它把**真实几何
# 也一起删了**：`cab_base`、`cab_btm`、`fan_base`、`fan_back`、`bv_ball`、
# `motor_body`、`tbox_body`、`chamber_cap_b`、`noz_b_s0` 等 38 个模型里共 122
# 个零件被静默丢掉 —— 「储罐控制柜机组」的罐体与机柜因此整件消失，SVG 只剩几根
# 散落型材；所有风机/冷却塔的 `fan_blade*` 也因含 `_b` 被判成螺栓而不进线稿。
# 线稿看着「结构合规」（viewBox、元素数、体积都过），但那台设备其实没画出来。
BOLT_NAME = re.compile(r"_b\d+$")


def part_elements(p, skip):
    name = p.get("name") or ""
    for t in skip:
        hit = t.search(name) if hasattr(t, "search") else (t in name)
        if hit:
            return []
    k = p["k"]
    mat = p.get("mat", "body")
    accent = mat == "accent"
    stroke = ACCENT if accent else STROKE
    side = ACCENT if accent else F_LEFT
    side2 = ACCENT if accent else F_RIGHT
    top = ACCENT if accent else F_TOP
    els = []

    def poly(pts3, fill, hint="", convex=True):
        uv = [proj(q) for q in pts3]
        raw = [(q[0], q[1]) for q in uv]
        h = hull(raw) if convex else raw
        if len(h) < 3:
            return None
        depth = sum(q[2] for q in uv) / len(uv)
        area = 0.0
        for i in range(len(h)):
            j = (i + 1) % len(h)
            area += h[i][0] * h[j][1] - h[j][0] * h[i][1]
        xs2 = [q[0] for q in h]
        ys2 = [q[1] for q in h]
        diag = math.hypot(max(xs2) - min(xs2), max(ys2) - min(ys2))
        els.append({"t": "poly", "pts": h, "fill": fill, "stroke": stroke,
                    "d": depth, "area": abs(area) / 2, "diag": diag,
                    "class": hint})
        return els[-1]

    def poly3(pts3, fill, hint, area):
        h = [proj(q)[:2] for q in pts3]
        if len(h) < 3:
            return None
        depth = sum(proj(q)[2] for q in pts3) / len(pts3)
        xs2 = [q[0] for q in h]
        ys2 = [q[1] for q in h]
        diag = math.hypot(max(xs2) - min(xs2), max(ys2) - min(ys2))
        els.append({"t": "poly", "pts": h, "fill": fill, "stroke": stroke,
                    "d": depth, "area": area, "diag": diag, "class": hint})
        return els[-1]

    if k == "box":
        sx, sy, sz = p["size"]
        c = p["c"]
        half = (sx / 2, sy / 2, sz / 2)
        corners = []
        for i in (0, 1):
            for j in (0, 1):
                for m in (0, 1):
                    corners.append((c[0] + (1 if i else -1) * half[0],
                                    c[1] + (1 if j else -1) * half[1],
                                    c[2] + (1 if m else -1) * half[2]))
        faces = [((0, 2, 3, 1), (0, 0, -1), F_DARK),
                 ((4, 5, 7, 6), (0, 0, 1), top),
                 ((0, 1, 5, 4), (0, -1, 0), side),
                 ((2, 6, 7, 3), (0, 1, 0), F_RIGHT),
                 ((0, 4, 6, 2), (-1, 0, 0), F_RIGHT),
                 ((1, 3, 7, 5), (1, 0, 0), side)]
        # 光从左上前方来；可见面按受光强弱分三档，立体感靠这个层次
        for idxs, nrm, _ in faces:
            nd = sum(nrm[q] * VIEW[q] for q in range(3))
            if nd <= 0.01:
                continue
            lit = nrm[0] * -0.42 + nrm[1] * -0.55 + nrm[2] * 0.72
            f = top if lit > 0.55 else (side if lit > 0.0 else F_RIGHT)
            poly([corners[t] for t in idxs], f, "face")

    elif k in ("cyl", "cone", "tube"):
        c = p["c"]
        ax = p["axis"]
        r = p["r"]
        r2 = p.get("r2") or r
        h = p["h"]
        rings = ring(c, ax, r, h / 2, 12)
        if abs(r2 - r) > 1e-4:
            rings = [rings[0], ring(c, ax, r2, h / 2, 12)[1]]
        poly(rings[0] + rings[1], side, "side")
        d0 = sum(proj(q)[2] for q in rings[0])
        d1 = sum(proj(q)[2] for q in rings[1])
        poly(rings[1] if d1 > d0 else rings[0], top, "cap")

    elif k == "sphere":
        c, r = p["c"], p["r"]
        poly([(c[0] + r * math.cos(2 * math.pi * i / 10),
               c[1] + r * math.sin(2 * math.pi * i / 10), c[2]) for i in range(10)],
             side, "sphere")

    elif k == "torus":
        c = p["c"]
        ax = p["axis"]
        R, rr = p["R"], p["r"]
        pts = []
        for q in ring(c, ax, R, 0.0, 10)[0]:
            for s in (1, 0, -1):
                pts.append((q[0] + (q[0] - c[0]) / R * rr * s,
                            q[1] + (q[1] - c[1]) / R * rr * s,
                            q[2] + (q[2] - c[2]) / R * rr * s))
        poly(pts, side, "torus")

    elif k == "revolve":
        # 旋转体：按真实旋转轴摆到世界坐标再投影（卧式罐必须沿 X）
        c = p["c"]
        prof = p["profile"]
        ax = norm3(p.get("axis") or (0, 0, 1))
        t = (0.0, 0.0, 1.0) if abs(ax[2]) < 0.9 else (1.0, 0.0, 0.0)
        ux = norm3(cross3(ax, t))
        uy = norm3(cross3(ax, ux))
        n = 12

        def at(rr, dz, a):
            cs, sn = math.cos(a), math.sin(a)
            return tuple(c[i] + (ux[i] * cs + uy[i] * sn) * rr + ax[i] * dz
                         for i in range(3))

        pts = [at(q[0], q[1], 2 * math.pi * i / n) for q in prof for i in range(n)]
        poly(pts, side, "rev")
        for q in (prof[0], prof[-1]):
            if q[0] < 1e-4:
                continue
            poly3([at(q[0], q[1], 2 * math.pi * i / n) for i in range(n)],
                  top, "cap", 1e7)

    elif k == "swept":
        # 弯管：中心线投影后按法向偏移成轮廓带，单条闭合路径（两侧 + 圆头）
        pts3 = [tuple(q) for q in p["pts"]]
        r = p["r"]
        uv = [proj(q) for q in pts3]
        line = [(q[0], q[1]) for q in uv]
        if len(line) > 6:
            line = [line[round(i * (len(line) - 1) / 5)] for i in range(6)]
        w = r * 0.86

        def tangent(i):
            if i == 0:
                dx, dy = line[1][0] - line[0][0], line[1][1] - line[0][1]
            elif i == len(line) - 1:
                dx, dy = line[-1][0] - line[-2][0], line[-1][1] - line[-2][1]
            else:
                dx = line[i + 1][0] - line[i - 1][0]
                dy = line[i + 1][1] - line[i - 1][1]
            L = math.hypot(dx, dy) or 1e-6
            return dx / L, dy / L

        left, right = [], []
        for i, q in enumerate(line):
            tx, ty = tangent(i)
            left.append((q[0] - ty * w, q[1] + tx * w))
            right.append((q[0] + ty * w, q[1] - tx * w))

        def cap(i, forward):
            q = line[i]
            tx, ty = tangent(i)
            if not forward:
                tx, ty = -tx, -ty
            nx, ny = -ty, tx
            return [(q[0] + (nx * math.cos(math.pi * t / 4) +
                             tx * math.sin(math.pi * t / 4)) * w,
                     q[1] + (ny * math.cos(math.pi * t / 4) +
                             ty * math.sin(math.pi * t / 4)) * w) for t in range(5)]

        outline = left + cap(len(line) - 1, True) + list(reversed(right)) + cap(0, False)[1:]
        depth = sum(q[2] for q in uv) / len(uv)
        els.append({"t": "poly", "pts": outline, "fill": side, "stroke": stroke,
                    "d": depth, "area": 2e9, "diag": 1e9, "class": "swept"})

    return els


def render(parts_json, out_svg, width=170, max_elems=48,
           skip=(BOLT_NAME,)):
    data = json.load(open(parts_json, encoding="utf-8"))
    els = []
    for p in data["parts"]:
        els.extend(part_elements(p, skip))
    if not els:
        raise SystemExit("no elements")

    xs = [q[0] for e in els for q in e["pts"]]
    ys = [q[1] for e in els for q in e["pts"]]
    u0, u1, v0, v1 = min(xs), max(xs), min(ys), max(ys)
    span = max(u1 - u0, v1 - v0, 1e-6)

    small = span * 0.035
    keep = [e for e in els if e["diag"] >= small]
    if len(keep) < 8:
        keep = els
    if len(keep) > max_elems:
        # swept 是管路的走向线，丢了一台设备就「断」了，无条件保留。
        # cap 只是圆柱的端面椭圆，同一台设备上会重复几十个 —— 必须限制名额，
        # 否则像「卧式蒸汽发生器」这种多圆柱设备，55 个 cap 会把 48 个名额全占满，
        # 画出来是一堆椭圆、没有筒身。剩下的名额按外接尺寸从大到小留给侧面/轮廓。
        swept = [e for e in keep if e["class"] == "swept"]
        caps = sorted([e for e in keep if e["class"] == "cap"],
                      key=lambda e: -e["diag"])
        rest = sorted([e for e in keep if e["class"] not in ("cap", "swept")],
                      key=lambda e: -e["diag"])
        cap_budget = max(4, (max_elems - len(swept)) // 2)
        keep = swept + caps[:cap_budget] + rest
        keep = keep[:max_elems]
    keep.sort(key=lambda e: e["d"])

    pad = 7.0
    sc = (width - 2 * pad) / span
    H = max(int(round((v1 - v0) * sc + 2 * pad)), 36)
    offx = pad - u0 * sc + ((width - 2 * pad) - (u1 - u0) * sc) / 2
    offy = pad - v0 * sc + ((H - 2 * pad) - (v1 - v0) * sc) / 2

    def draw(sel):
        body = []
        for e in sel:
            pts = [(fmt(q[0] * sc + offx), fmt(H - (q[1] * sc + offy)))
                   for q in e["pts"]]
            if len(pts) < 3:
                continue
            d = "M" + " ".join(f"{a} {b}" for a, b in pts) + "Z"
            if len(d) > 390:
                continue
            # 根元素已声明 stroke，同色时不再逐条重复（省 ~18 字节/条，
            # 直接换成能多画 10 条轮廓 —— 4KB 上限下这是最划算的一笔）
            st = "" if e["stroke"] == STROKE else f' stroke="{e["stroke"]}"'
            body.append(f'  <path d="{d}" fill="{e["fill"]}"{st}/>')
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {H}" '
                f'fill="none" stroke="{STROKE}" stroke-width="1.6" '
                f'stroke-linejoin="round" stroke-linecap="round">\n'
                + "\n".join(body) + "\n</svg>\n")

    svg = draw(keep)
    # 4KB 硬上限：由小到大逐步裁掉次要面。先裁侧/轮廓，再退让端面椭圆；
    # swept（管路走向）留到最后。旧版一旦候选为空就 break，而「名额全被 cap
    # 占满」时候选恰好为空 —— 于是 4309 字节的 SVG 带着超限直接落盘。
    while len(svg.encode()) > MAX_BYTES and len(keep) > 10:
        cand = [j for j, e in enumerate(keep) if e["class"] not in ("swept", "cap")]
        if not cand:
            cand = [j for j, e in enumerate(keep) if e["class"] == "cap"]
        if not cand:
            cand = list(range(len(keep)))
        drop = min(cand, key=lambda j: keep[j]["diag"])
        keep.pop(drop)
        svg = draw(keep)
    if not svg.count("<path"):
        raise SystemExit("degenerate")
    with open(out_svg, "w", encoding="utf-8", newline="\n") as f:
        f.write(svg)
    return svg.count("<path"), len(svg.encode()), width, H


if __name__ == "__main__":
    args = list(sys.argv[1:])
    width, max_elems = 170, 48
    if "--width" in args:
        i = args.index("--width")
        width = int(args[i + 1])
        del args[i:i + 2]
    if "--max-elems" in args:
        i = args.index("--max-elems")
        max_elems = int(args[i + 1])
        del args[i:i + 2]
    n, size, W, H = render(args[0], args[1], width, max_elems)
    print(f"SVG {args[1]} paths={n} bytes={size} viewBox={W}x{H}")
