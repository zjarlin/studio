#!/usr/bin/env python3
"""把 Blender 建模时记录的零件几何，按**等轴测投影**写成 SVG 立体线稿。

这是同一份几何的平行投影，不是照着重画：GLB 里每个圆柱/箱体/旋转体
都在等轴测视图里换成它真实的外轮廓 + 端面椭圆，按深度从远到近叠放。
所以 SVG 与 GLB 永远同源 —— 改模型，SVG 跟着变，不可能漂移。

用法：
  python3 tools/blender/project-svg.py <parts.json> <out.svg> [--width 170] [--max-elems 56]
"""
import json
import math
import sys

STROKE = "#33475b"
ACCENT = "#4d8d9d"
F_TOP = "#f7fafc"
F_LEFT = "#eef3f8"
F_RIGHT = "#dbe6f0"

COS30 = math.sqrt(3) / 2
VIEW = (1.0, -1.0, 1.0)          # 相机方向（指向相机）


def fmt(v):
    """整数坐标：等轴测线稿不需要半像素精度，压缩到 4KB 以内。"""
    return "%d" % round(v)


def proj(p):
    x, y, z = p
    u = (x - y) * COS30
    v = z + (x + y) * 0.5
    d = x - y + z
    return u, v, d


def hull(points):
    pts = sorted(set((round(p[0], 5), round(p[1], 5)) for p in points))
    if len(pts) <= 2:
        return pts

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lower = []
    for p in pts:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0:
            lower.pop()
        lower.append(p)
    upper = []
    for p in reversed(pts):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0:
            upper.pop()
        upper.append(p)
    return lower[:-1] + upper[:-1]


def ring(c, axis, r, half, n=16):
    """垂直于 axis、位于 c±half 的圆周采样点。"""
    ax = axis
    if abs(ax[0]) < 0.9:
        t = (1.0, 0.0, 0.0)
    else:
        t = (0.0, 1.0, 0.0)
    ux = cross3(ax, t)
    uy = cross3(ax, ux)
    norm = math.sqrt(sum(v * v for v in ux)) or 1
    ux = tuple(v / norm for v in ux)
    norm = math.sqrt(sum(v * v for v in uy)) or 1
    uy = tuple(v / norm for v in uy)
    out = []
    for s in (-1, 1):
        base = (c[0] + ax[0] * half * s, c[1] + ax[1] * half * s, c[2] + ax[2] * half * s)
        ring_pts = []
        for i in range(n):
            a = 2 * math.pi * i / n
            ring_pts.append((base[0] + (ux[0] * math.cos(a) + uy[0] * math.sin(a)) * r,
                             base[1] + (ux[1] * math.cos(a) + uy[1] * math.sin(a)) * r,
                             base[2] + (ux[2] * math.cos(a) + uy[2] * math.sin(a)) * r))
        out.append(ring_pts)
    return out


def cross3(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def norm3(v):
    n = math.sqrt(sum(q * q for q in v)) or 1
    return (v[0] / n, v[1] / n, v[2] / n)


def part_elements(p, skip):
    name = p.get("name") or ""
    if any(t in name for t in skip):
        return []
    k = p["k"]
    mat = p.get("mat", "body")
    accent = mat == "accent"
    stroke = ACCENT if accent else STROKE
    side = ACCENT if accent else F_LEFT
    top = ACCENT if accent else F_TOP
    els = []

    def poly(pts3, fill, hint=""):
        uv = [proj(q) for q in pts3]
        h = hull([(q[0], q[1]) for q in uv])
        if len(h) < 3:
            return None
        depth = sum(q[2] for q in uv) / len(uv)
        area = 0.0
        for i in range(len(h)):
            j = (i + 1) % len(h)
            area += h[i][0] * h[j][1] - h[j][0] * h[i][1]
        els.append({"t": "poly", "pts": h, "fill": fill, "stroke": stroke,
                    "d": depth, "area": abs(area) / 2, "class": hint})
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
        # 8 点索引：i*4 + j*2 + m
        faces = [((0, 2, 3, 1), (0, 0, -1), F_RIGHT),   # bottom
                 ((4, 5, 7, 6), (0, 0, 1), top),        # top
                 ((0, 1, 5, 4), (0, -1, 0), side),      # -Y
                 ((2, 6, 7, 3), (0, 1, 0), side),       # +Y
                 ((0, 4, 6, 2), (-1, 0, 0), side),      # -X
                 ((1, 3, 7, 5), (1, 0, 0), side)]       # +X
        for idxs, nrm, fill in faces:
            if sum(nrm[q] * VIEW[q] for q in range(3)) <= 0.01:
                continue
            poly([corners[t] for t in idxs], fill, "face")

    elif k in ("cyl", "cone", "tube"):
        c = p["c"]
        ax = norm3(p["axis"])
        r = p["r"]
        r2 = p.get("r2") or r
        h = p["h"]
        rings = ring(c, ax, r, h / 2, 10)
        # 圆台：另一端半径不同，重算
        if abs(r2 - r) > 1e-4:
            rings = [rings[0], ring(c, ax, r2, h / 2, 10)[1]]
        allp = rings[0] + rings[1]
        body = poly(allp, side, "side")
        # 近端椭圆
        d0 = sum(proj(q)[2] for q in rings[0])
        d1 = sum(proj(q)[2] for q in rings[1])
        cap = rings[1] if d1 > d0 else rings[0]
        poly(cap, top, "cap")
        if body:
            body["area"] *= 1.0

    elif k == "sphere":
        c = p["c"]
        r = p["r"]
        pts = []
        for i in range(10):
            a = 2 * math.pi * i / 10
            pts.append((c[0] + r * math.cos(a), c[1] + r * math.sin(a), c[2]))
        poly(pts, side, "sphere")

    elif k == "torus":
        c = p["c"]
        ax = norm3(p["axis"])
        R, rr = p["R"], p["r"]
        pts = []
        ring_c = ring(c, ax, R, 0.0, 10)[0]
        for q in ring_c:
            pts.append(q)
            pts.append((q[0] + (q[0] - c[0]) / R * rr, q[1] + (q[1] - c[1]) / R * rr,
                        q[2] + (q[2] - c[2]) / R * rr))
            pts.append((q[0] - (q[0] - c[0]) / R * rr, q[1] - (q[1] - c[1]) / R * rr,
                        q[2] - (q[2] - c[2]) / R * rr))
        poly(pts, side, "torus")

    elif k == "revolve":
        c = p["c"]
        prof = p["profile"]
        ax = norm3(p.get("axis") or (0, 0, 1))
        pts = []
        n = 10
        for q in prof:
            rr, dz = q[0], q[1]
            for i in range(n):
                a = 2 * math.pi * i / n
                pts.append((c[0] + rr * math.cos(a), c[1] + rr * math.sin(a), c[2] + dz))
        poly(pts, side, "rev")
        top_z = max(q[1] for q in prof)
        rtop = max((q[0] for q in prof if abs(q[1] - top_z) < 1e-6), default=0.0)
        if rtop > 1e-4:
            cap = [(c[0] + rtop * math.cos(2 * math.pi * i / 10),
                    c[1] + rtop * math.sin(2 * math.pi * i / 10),
                    c[2] + top_z) for i in range(10)]
            poly(cap, top, "cap")
    return els


def render(parts_json, out_svg, width=170, max_elems=34,
           skip=("_b", "bolt", "fin")):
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

    # 过滤掉投影面积过小的件（螺栓、散热筋、垫片）
    area_min = (span * 0.022) ** 2
    els = [e for e in els if e["area"] >= area_min] or els
    # 端面/顶面优先保留（它们提供 3D 读法）
    if len(els) > max_elems:
        caps = [e for e in els if e["class"] in ("cap", "top")]
        rest = sorted([e for e in els if e["class"] not in ("cap", "top")],
                      key=lambda e: -e["area"])
        els = (caps + rest)[:max_elems]
    els.sort(key=lambda e: e["d"])

    pad = 7.0
    sc = (width - 2 * pad) / span
    H = max(int(round((v1 - v0) * sc + 2 * pad)), 36)
    offx = pad - u0 * sc + ((width - 2 * pad) - (u1 - u0) * sc) / 2
    offy = pad - v0 * sc + ((H - 2 * pad) - (v1 - v0) * sc) / 2

    body = []
    for e in els:
        pts = [(fmt((q[0] * sc + offx)), fmt(H - (q[1] * sc + offy))) for q in e["pts"]]
        if len(pts) < 3:
            continue
        d = "M" + " ".join(f"{a} {b}" for a, b in pts) + "Z"
        if len(d) > 380:
            continue
        body.append(f'  <path d="{d}" fill="{e["fill"]}" stroke="{e["stroke"]}" />')

    if not body:
        raise SystemExit("degenerate")
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {H}" '
           f'fill="none" stroke="{STROKE}" stroke-width="1.6" '
           f'stroke-linejoin="round" stroke-linecap="round">\n'
           + "\n".join(body) + "\n</svg>\n")
    with open(out_svg, "w", encoding="utf-8", newline="\n") as f:
        f.write(svg)
    return len(body), len(svg.encode()), width, H


if __name__ == "__main__":
    args = list(sys.argv[1:])
    width, max_elems = 170, 34
    if "--width" in args:
        i = args.index("--width")
        width = int(args[i + 1])
        del args[i:i + 2]
    if "--max-elems" in args:
        i = args.index("--max-elems")
        max_elems = int(args[i + 1])
        del args[i:i + 2]
    n, size, W, H = render(args[0], args[1], width, max_elems)
    print(f"SVG {args[1]} elements={n} bytes={size} viewBox={W}x{H}")
