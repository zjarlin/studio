"""共用零件库：把工业设备拆成可复用装配件。

所有函数接收 Kit 实例，返回 None。长度单位任意（run.py 会统一归一化到长边 2.0）。

命名约定：名字里带 `bolt` / `_b` / `fin` / `rub` 的零件在等轴测投影里会被丢弃
（它们只会把线稿糊成一团），在 GLB 里保留（提供真实细节）。
"""
import math

TAU = 2 * math.pi


# ============ 通用结构 ============

def beam(k, p0, p1, w=0.06, h=0.06, mat="dark", name="beam"):
    """两点之间的方钢（任意朝向）。"""
    d = (p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2])
    L = math.sqrt(sum(q * q for q in d)) or 1e-6
    c = ((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2)
    return k.cyl(w, L, c, axis=d, mat=mat, name=name, verts=4)


def frame(k, x0, x1, y0, y1, z, w=0.07, mat="dark", name="frame"):
    """矩形底架：4 根横梁。"""
    beam(k, (x0, y0, z), (x1, y0, z), w, mat=mat, name=name + "a")
    beam(k, (x0, y1, z), (x1, y1, z), w, mat=mat, name=name + "b")
    beam(k, (x0, y0, z), (x0, y1, z), w, mat=mat, name=name + "c")
    beam(k, (x1, y0, z), (x1, y1, z), w, mat=mat, name=name + "d")


def skid(k, sx, sy, z=0.0, th=0.09, mat="dark", name="base"):
    """整块底板 + 四个支脚。"""
    k.box((sx, sy, th), (0, 0, z + th / 2), mat=mat, name=name)
    for dx in (-sx / 2 + 0.12, sx / 2 - 0.12):
        for dy in (-sy / 2 + 0.08, sy / 2 - 0.08):
            k.box((0.16, 0.14, 0.06), (dx, dy, z - 0.03), mat=mat,
                  name=name + "_ft")


def plinth(k, sx, sy, z_top=0.22, mat="dark", name="plinth", feet=True,
           c=(0.0, 0.0)):
    """设备底架：顶面正好在 z_top 的整块底板（+ 四角地脚垫）。

    与 skid() 的区别是**顶面高度可指定**：`seat()` 靠这个数把设备托上去，
    所以先定基准面、再放设备，就不会出现「设备悬在底板上方」的断层。
    """
    k.box((sx, sy, z_top), (c[0], c[1], z_top / 2), mat=mat, name=name)
    if feet:
        for dx in (-sx / 2 + 0.14, sx / 2 - 0.14):
            for dy in (-sy / 2 + 0.12, sy / 2 - 0.12):
                k.box((0.20, 0.16, 0.05), (c[0] + dx, c[1] + dy, z_top + 0.025),
                      mat="steel", name=name + "_pad")
    return k


def seat(k, c, z_top, bottom, w, d, mat="dark", name="seat"):
    """设备支座：把设备底面 bottom 托到基准面 z_top 上（自动插入 30mm 消除缝隙）。

    bottom <= z_top（设备本来就落进底架）时不生成，避免负高度方块。
    """
    if bottom - z_top < 0.02:
        return k
    h = bottom - z_top + 0.03
    k.box((w, d, h), (c[0], c[1], z_top - 0.03 + h / 2), mat=mat, name=name)
    return k


def legs(k, r, h, n=4, z0=0.0, mat="dark", name="leg", phase=math.pi / 4):
    """沿圆周均布的直支腿。"""
    for i in range(n):
        a = phase + TAU * i / n
        k.cyl(0.035, h, (r * math.cos(a), r * math.sin(a), z0 + h / 2),
              mat=mat, name=f"{name}{i}", verts=8)


def saddle(k, R, L, y, z, mat="dark", name="saddle"):
    """卧式罐鞍座：两块梯形支承。"""
    for s in (-1, 1):
        yy = y + s * L / 2
        k.box((0.10, 0.24, R * 1.1), (0, yy, z + R * 0.55), mat=mat, name=name + "w")
        k.box((0.52, 0.26, 0.07), (0, yy, z + 0.035), mat=mat, name=name + "b")


def handrail(k, r, top, n=8, mat="steel", name="rail", phase=0.0):
    """罐顶护栏：立杆 + 一道横圈。"""
    for i in range(n):
        a = phase + TAU * i / n
        x, y = r * math.cos(a), r * math.sin(a)
        k.cyl(0.016, 0.34, (x, y, top + 0.17), mat=mat, name=f"{name}p{i}", verts=6)
    ring = [(r * math.cos(TAU * i / 18), r * math.sin(TAU * i / 18), top + 0.32)
            for i in range(19)]
    k.pipe(ring, 0.014, mat=mat, name=name + "top", verts=6)


# ============ 电机 ============

def motor(k, c, axis=(1, 0, 0), r=0.24, L=0.56, fins=10, mat="body",
          name="motor", terminal=True, base=None):
    """三相异步电机：机体 + 散热筋 + 两端盖 + 接线盒 + 底脚。

    base: 给定基准面高度（底架顶面）时，自动补一段底脚支座到该面，
          保证电机和底架是**接上**的（早期版本留 0.2m 空气，模型是断的）。
    """
    ax = axis
    k.cyl(r, L, c, axis=ax, mat=mat, name=name, verts=36)
    # 端盖
    for s in (-1, 1):
        p = (c[0] + ax[0] * s * L / 2, c[1] + ax[1] * s * L / 2, c[2] + ax[2] * s * L / 2)
        k.cyl(r * 0.97, 0.05, p, axis=ax, mat="steel", name=f"{name}_cap{s}", verts=28)
    # 散热筋
    for i in range(fins):
        a = TAU * i / fins
        if abs(ax[0]) > 0.5:      # 轴沿 X
            k.box((L * 0.80, 0.035, 0.05),
                  (c[0], c[1] + r * math.cos(a), c[2] + r * math.sin(a)),
                  rot=(-a, 0, 0), mat=mat, name=f"{name}_fin{i}")
        else:
            k.box((0.035, L * 0.80, 0.05),
                  (c[0] + r * math.cos(a), c[1], c[2] + r * math.sin(a)),
                  rot=(0, a, 0), mat=mat, name=f"{name}_fin{i}")
    if terminal:
        k.box((L * 0.28, 0.13, 0.10),
              (c[0], c[1], c[2] + r + 0.04), mat="dark", name=name + "_tbox")
    # 底脚
    foot_z = c[2] - r * 0.92
    for s in (-1, 1):
        k.box((0.16, r * 1.9, 0.08),
              (c[0] + ax[0] * s * L * 0.3, c[1], foot_z),
              mat="dark", name=f"{name}_foot{s}")
    # 底脚到基准面的支座（只对卧式电机；立式电机靠法兰坐在泵头上）
    if base is not None and abs(ax[2]) < 0.5:
        for s in (-1, 1):
            seat(k, (c[0] + ax[0] * s * L * 0.3, c[1]), base,
                 foot_z - 0.04, 0.20, r * 1.6,
                 name=f"{name}_ped{s}")
    return k


def shaft(k, c, axis, r=0.06, L=0.3, mat="steel", name="shaft"):
    k.cyl(r, L, c, axis=axis, mat=mat, name=name, verts=16)
    return k


def coupling_guard(k, c, axis, r=0.17, L=0.2, name="cguard"):
    k.cyl(r, L, c, axis=axis, mat="accent", name=name, verts=24)
    return k


# ============ 泵 ============

def pump_volute(k, c, axis=(1, 0, 0), r=0.46, th=0.40, out="up", name="volute",
                base=None):
    """蜗壳：圆盘泵体 + 前盖螺栓圈 + 切向出口 + 轴向吸入。

    base: 给定底架顶面高度时自动补泵脚支座（泵壳底面 r 以下接到底架）。
    """
    ax = axis
    k.cyl(r, th, c, axis=ax, mat="body", name=name, verts=36)
    # 前盖（法面朝 +axis）
    fc = (c[0] + ax[0] * (th / 2 + 0.02), c[1] + ax[1] * (th / 2 + 0.02),
          c[2] + ax[2] * (th / 2 + 0.02))
    k.flange(r * 0.87, fc, axis=ax, thick=0.05, mat="steel", name=name + "_cover",
             n_bolts=10)
    # 吸入接管（沿轴向前）
    sc = (c[0] + ax[0] * (th / 2 + 0.14), c[1], c[2])
    k.cyl(r * 0.32, 0.24, sc, axis=ax, mat="body", name=name + "_suct", verts=28)
    k.flange(r * 0.50, (c[0] + ax[0] * (th / 2 + 0.26), c[1], c[2]), axis=ax,
             mat="steel", name=name + "_sfl", n_bolts=8)
    # 切向出口
    ex = c[0] + (r * 0.30 if abs(ax[0]) > 0.5 else 0.0)
    k.pipe([(ex, c[1], c[2] + r * 0.70), (ex, c[1], c[2] + r * 1.42)],
           r * 0.25, mat="body", name=name + "_out")
    k.flange(r * 0.38, (ex, c[1], c[2] + r * 1.44), axis=(0, 0, 1), mat="steel",
             name=name + "_ofl", n_bolts=8)
    k.pipe([(c[0], c[1], c[2] + r * 0.95), (ex, c[1], c[2] + r * 0.95)],
           r * 0.25, mat="body", name=name + "_elb")
    if base is not None:
        seat(k, c, base, c[2] - r, th * 1.25, r * 0.72, name=name + "_ped")
    return k


def pump_stage_stack(k, c, axis, r=0.30, n=3, pitch=0.16, name="stage"):
    """立式多级泵的级堆：n 个圆盘。"""
    for i in range(n):
        o = c
        p = (o[0] + axis[0] * (i - (n - 1) / 2) * pitch,
             o[1] + axis[1] * (i - (n - 1) / 2) * pitch,
             o[2] + axis[2] * (i - (n - 1) / 2) * pitch)
        k.cyl(r, pitch * 0.82, p, axis=axis, mat="body", name=f"{name}{i}", verts=28)
    return k


# ============ 阀 ============

def valve_body(k, c, axis=(1, 0, 0), r=0.24, L=0.52, name="vbody"):
    """阀体：中段鼓形 + 两侧法兰接管。

    接管必须从鼓形**内部**起，否则中段与接管之间会留一圈真空隙
    （早期版本用 ±L/4 鼓形 + ±L/2 接管，模型是断的，SVG 里也看得见）。
    """
    ax = axis
    k.revolve([(r * 0.92, -L * 0.50), (r, 0.0), (r * 0.92, L * 0.50)], c=c, axis=ax,
              mat="body", name=name)
    for s in (-1, 1):
        p = (c[0] + ax[0] * s * L * 0.44, c[1] + ax[1] * s * L * 0.44,
             c[2] + ax[2] * s * L * 0.44)
        k.cyl(r * 0.66, L * 0.40, p, axis=ax, mat="body", name=f"{name}_n{s}", verts=24)
        q = (c[0] + ax[0] * s * L * 0.58, c[1] + ax[1] * s * L * 0.58,
             c[2] + ax[2] * s * L * 0.58)
        k.flange(r * 0.95, q, axis=ax, mat="steel", name=f"{name}_fl{s}", n_bolts=8)
    return k


def valve_bonnet(k, c, h=0.30, r=0.115, name="bonnet", stem_r=0.028):
    """阀盖 + 阀杆（竖直向上）。"""
    k.revolve([(r, 0.0), (r * 0.82, h * 0.42), (r * 0.62, h)],
              c=c, mat="body", name=name)
    k.cyl(stem_r, h * 0.72, (c[0], c[1], c[2] + h * 0.78), mat="steel",
          name=name + "_stem", verts=12)
    return k


def handwheel(k, c, R=0.16, axis=(0, 0, 1), name="wheel", spokes=3):
    """手轮：外环 + 轮毂 + 辐条。"""
    k.torus(R, 0.022, c, axis=axis, mat="dark", name=name, major=28, minor=8)
    k.cyl(0.045, 0.05, c, axis=axis, mat="dark", name=name + "_hub", verts=16)
    ax = axis
    ref = (1, 0, 0) if abs(ax[0]) < 0.9 else (0, 1, 0)
    u = (ax[1] * ref[2] - ax[2] * ref[1], ax[2] * ref[0] - ax[0] * ref[2],
         ax[0] * ref[1] - ax[1] * ref[0])
    n = math.sqrt(sum(q * q for q in u)) or 1
    u = tuple(q / n for q in u)
    for i in range(spokes):
        a = TAU * i / spokes
        v = (ax[1] * u[2] - ax[2] * u[1], ax[2] * u[0] - ax[0] * u[2],
             ax[0] * u[1] - ax[1] * u[0])
        p = (c[0] + (u[0] * math.cos(a) + v[0] * math.sin(a)) * R / 2,
             c[1] + (u[1] * math.cos(a) + v[1] * math.sin(a)) * R / 2,
             c[2] + (u[2] * math.cos(a) + v[2] * math.sin(a)) * R / 2)
        k.box((R, 0.024, 0.024), p,
              rot=(0, 0, a) if abs(ax[2]) > 0.9 else (0, a, 0),
              mat="dark", name=f"{name}_sp{i}")
    return k


def actuator(k, c, r=0.14, h=0.26, name="act"):
    """气动/电动执行器：立柱 + 圆柱头 + 接线盒。"""
    k.cyl(r * 0.55, h * 0.35, (c[0], c[1], c[2] + h * 0.18), mat="steel",
          name=name + "_neck", verts=20)
    k.cyl(r, h * 0.62, (c[0], c[1], c[2] + h * 0.62), mat="accent",
          name=name + "_head", verts=28)
    k.box((r * 0.9, r * 0.7, h * 0.16),
          (c[0] + r * 0.85, c[1], c[2] + h * 0.62), mat="dark", name=name + "_box")
    return k


# ============ 罐 ============

def tank_vertical(k, c, r=0.62, h=1.4, mat="shell", name="tank",
                  top="ellipse", bottom="ellipse", legs_h=0.22, rail=False):
    """立式罐：筒体 + 上下封头 + 支腿 + 顶接管。"""
    z0 = c[2]
    prof = []
    if bottom == "cone":
        prof += [(0.0, 0.0), (r, h * 0.13)]
    elif bottom == "ellipse":
        prof += [(0.0, 0.0)] + [(r * math.sin(math.pi / 2 * i / 6), r * 0.5 * (1 - math.cos(math.pi / 2 * i / 6)))
                                for i in range(1, 7)]
    else:
        prof.append((r, 0.0))
    prof += [(r, h - 0.0)]
    if top == "ellipse":
        prof += [(r * math.cos(math.pi / 2 * i / 6), h + r * 0.5 * math.sin(math.pi / 2 * i / 6))
                 for i in range(1, 7)] + [(0.0, h + r * 0.5)]
    elif top == "cone":
        prof += [(0.0, h + r * 0.45)]
    k.revolve(prof, c=(c[0], c[1], z0), mat=mat, name=name, segs=32)
    # 支腿
    lr = r * 0.86
    for i in range(4):
        a = math.pi / 4 + TAU * i / 4
        k.cyl(0.055, legs_h, (c[0] + lr * math.cos(a), c[1] + lr * math.sin(a),
                              z0 - legs_h / 2 + 0.02), mat="dark",
              name=f"{name}_leg{i}", verts=10)
    # 顶接管
    k.pipe([(c[0], c[1], z0 + h + r * 0.46), (c[0], c[1], z0 + h + r * 0.46 + 0.22)],
           0.07, mat="body", name=name + "_noz")
    k.flange(0.12, (c[0], c[1], z0 + h + r * 0.46 + 0.22), axis=(0, 0, 1),
             mat="steel", name=name + "_nozfl", n_bolts=8)
    if rail:
        handrail(k, r * 0.8, z0 + h + r * 0.20, mat="steel", name=name + "_rail")
    return k


def tank_horizontal(k, c, r=0.5, L=1.5, axis=(1, 0, 0), mat="shell", name="htank",
                    saddles=True, manhole=True):
    """卧式罐：筒体 + 两端椭圆封头 + 鞍座 + 人孔。"""
    ax = axis
    prof = [(0.0, -L / 2 - r * 0.5)]
    prof += [(r * math.sin(math.pi / 2 * i / 6), -L / 2 - r * 0.5 * math.cos(math.pi / 2 * i / 6))
             for i in range(1, 7)]
    prof += [(r, L / 2)]
    prof += [(r * math.cos(math.pi / 2 * i / 6), L / 2 + r * 0.5 * math.sin(math.pi / 2 * i / 6))
             for i in range(1, 7)] + [(0.0, L / 2 + r * 0.5)]
    k.revolve(prof, c=c, axis=ax, mat=mat, name=name, segs=32)
    z = c[2]
    if saddles:
        for s in (-1, 1):
            yy = L * 0.30 * s
            p = (c[0] + ax[0] * yy, c[1] + ax[1] * yy, c[2])
            k.box((0.12 if abs(ax[1]) > 0.5 else 0.24, 0.30, r * 1.15),
                  (p[0], p[1], z - r * 0.55), mat="dark", name=f"{name}_sd{s}w")
            k.box((0.60 if abs(ax[1]) > 0.5 else 0.34, 0.34, 0.08),
                  (p[0], p[1], z - r * 1.08), mat="dark", name=f"{name}_sd{s}b")
    if manhole:
        k.cyl(0.14, 0.07, (c[0], c[1], z + r * 0.99), mat="steel",
              name=name + "_mh", verts=24)
        k.torus(0.15, 0.02, (c[0], c[1], z + r * 1.03), mat="steel",
                name=name + "_mhr", major=24, minor=6)
    return k


def agitator(k, c, top, r=0.09, h=0.9, blades=3, name="agit"):
    """搅拌器：驱动 + 轴 + 桨叶。"""
    motor(k, (c[0], c[1], top + 0.16), axis=(0, 0, 1), r=0.13, L=0.22,
          fins=4, name=name + "_drv")
    k.cyl(r * 0.5, h, (c[0], c[1], top - h / 2), mat="steel", name=name + "_shaft",
          verts=12)
    for i in range(blades):
        a = TAU * i / blades
        k.box((0.22, 0.02, 0.09),
              (c[0] + 0.16 * math.cos(a), c[1] + 0.16 * math.sin(a), top - h),
              rot=(0, 0, a), mat="steel", name=f"{name}_b{i}")
    return k


# ============ 换热 ============

def heat_exchanger(k, c, r=0.34, L=1.1, axis=(1, 0, 0), name="hx",
                   nozzles=4, heads=True):
    """管壳式换热器：壳体 + 两端管板/封头 + 上下接管。"""
    ax = axis
    k.cyl(r, L, c, axis=ax, mat="body", name=name, verts=44)
    for s in (-1, 1):
        p = (c[0] + ax[0] * s * (L / 2 + 0.06), c[1] + ax[1] * s * (L / 2 + 0.06),
             c[2] + ax[2] * s * (L / 2 + 0.06))
        k.cyl(r * 1.06, 0.10, p, axis=ax, mat="steel", name=f"{name}_tp{s}", verts=36)
        if heads:
            # 封头必须紧贴管板外端面：管板中心 ±(L/2+0.06)、厚 0.10
            # → 外端面在 ±(L/2+0.11)；剖面从 0 起算，故 c 取该处，
            # 旧版取 ±(L/2+0.17)，封头整片飘在管板外面 0.06 —— 换热器两头是断的
            off = L / 2 + 0.11
            q = (c[0] + ax[0] * s * off, c[1] + ax[1] * s * off,
                 c[2] + ax[2] * s * off)
            prof = [(r * 0.98, 0.0), (r * 0.72, 0.09), (0.0, 0.16)]
            if s < 0:
                # 反端封头要朝 -axis 鼓出：翻转的是**轴向** dz，不是半径
                # （早期把半径取了负，结果封头还是往壳体里翻）
                prof = [(q0, -q1) for q0, q1 in prof]
            k.revolve(prof, c=q, axis=ax, mat="shell", name=f"{name}_hd{s}")
    for i in range(nozzles):
        s = 1 if i % 2 == 0 else -1
        off = L * (0.22 if i < 2 else 0.30)
        p = (c[0] + ax[0] * off * (1 if i < 2 else -1), c[1], c[2] + s * r)
        k.pipe([(p[0], p[1], p[2]), (p[0], p[1], p[2] + s * 0.18)], r * 0.28,
               mat="body", name=f"{name}_nz{i}")
        k.flange(r * 0.44, (p[0], p[1], p[2] + s * 0.18), axis=(0, 0, s),
                 mat="steel", name=f"{name}_nzf{i}", n_bolts=6)
    return k


def cooling_tower(k, c, r_bottom=0.75, r_waist=0.52, h=1.5, name="tower"):
    """双曲线冷却塔：旋转双曲面塔身 + 底部立柱 + 顶部平台。"""
    prof = []
    steps = 14
    for i in range(steps + 1):
        t = i / steps
        z = h * t
        rr = r_waist + (r_bottom - r_waist) * ((t - 0.62) / 0.62) ** 2
        prof.append((rr, z))
    k.revolve(prof, c=c, mat="shell", name=name, segs=56)
    for i in range(18):
        a = TAU * i / 18
        k.cyl(0.04, 0.24, (c[0] + r_bottom * 0.94 * math.cos(a),
                           c[1] + r_bottom * 0.94 * math.sin(a), c[2] + 0.12),
              mat="dark", name=f"{name}_c{i}", verts=8)
    k.revolve([(r_bottom * 0.90, 0.0), (r_waist * 1.05, 0.06)],
              c=c, mat="dark", name=name + "_pond", segs=40)
    return k


# ============ 风机 ============

def fan_centrifugal(k, c, r=0.55, th=0.42, axis=(0, 0, 0), name="fan",
                    outlet="up"):
    """离心风机：蜗壳 + 进气口 + 出气口 + 叶轮。

    蜗壳必须是**中空筒体**（tube），不是实心圆柱。旧版写 k.cyl(r, th, c)，
    整根实心圆盘把叶轮和内腔全填死，加上进气口也是实心柱塞，渲出来就是个
    「带螺栓的闷筒」，从任何角度都读不出离心风机 —— 三台离心机
    （离心风机 / 卧式离心风机 / 离心鼓风机）都栽在这同一句上。
    """
    ax = axis if any(axis) else (1, 0, 0)
    L = math.sqrt(sum(v * v for v in ax)) or 1.0
    A = tuple(v / L for v in ax)          # 单位轴，纯元组够用
    WALL = max(0.05, r * 0.12)
    r_in = r - WALL
    k.tube(r, r_in, th, c, axis=ax, mat="body", name=name, verts=36)
    # 后盖：封住背面，否则从正面进气口一眼看穿到背景
    d = th / 2 - 0.015
    back = (c[0] - A[0] * d, c[1] - A[1] * d, c[2] - A[2] * d)
    k.cyl(r, 0.03, back, axis=ax, mat="body", name=name + "_back", verts=36)
    # 前侧进气法兰圈（中空）
    f = th / 2 + 0.02
    front = (c[0] + A[0] * f, c[1] + A[1] * f, c[2] + A[2] * f)
    # 进气法兰圈用 tube 直接画：flange() 的内径固定 r*0.55，会把叶轮挡住大半；
    # 离心风机进风口本来就该接近叶轮外径（风从整个叶轮面轴向进入）
    cp_r, cp_ri = r * 0.95, r_in - r * 0.01
    k.tube(cp_r, cp_ri, 0.05, front, axis=ax, mat="steel",
           name=name + "_cp", verts=36)
    k.bolts(12, cp_r * 0.90, max(0.012, r * 0.05), 0.075, front, axis=ax,
            name=name + "_cpb")
    # 叶轮：轮毂沿轴贯穿内腔，N 片后向窄叶，端面顶到进气法兰背面 → 正面透视可见
    # 叶轮要按离心风机的真实比例做：**轮毂小、叶片窄而密、后向倾斜**。
    # 前面几版把叶片做成 18 片很宽的径向板，渲染出来被读成「三脚架式的撑杆」，
    # 还是不像叶轮。真实的多叶离心叶轮是几十片窄长圆弧叶，径向高度约占半径一半。
    r_hub, r_tip = r * 0.12, r_in - r * 0.045
    n_blade = 32
    x0, x1 = -th / 2 + 0.05, th / 2 + 0.005
    blade_len = x1 - x0
    m = (x0 + x1) / 2
    cen = (c[0] + A[0] * m, c[1] + A[1] * m, c[2] + A[2] * m)
    k.cyl(r_hub, blade_len, cen, axis=ax, mat="dark", name=name + "_hub",
          verts=24)
    r_mid = (r_hub + r_tip) / 2
    h_blade = r_tip - r_hub
    # 叶片厚 = 切向宽度；取 (2π·r_mid / n) 的四成，片间留出可见缝隙
    w_blade = 0.40 * TAU * r_mid / n_blade
    for i in range(n_blade):
        a = TAU * i / n_blade
        # 后向倾斜 20°：叶片沿径向伸出时向旋转反方向偏，这是离心叶轮的识别特征
        tilt = math.radians(20)
        if abs(A[0]) > 0.5:                     # 轴沿 X：叶片绕 X 排布
            p = (cen[0], c[1] + r_mid * math.cos(a), c[2] + r_mid * math.sin(a))
            rot = (-a, tilt, 0)
            size = (blade_len, w_blade, h_blade)
        else:                                  # 轴沿 Z：叶片绕 Z 排布
            p = (c[0] + r_mid * math.cos(a), c[1] + r_mid * math.sin(a), cen[2])
            rot = (0, 0, a)
            size = (h_blade, w_blade, blade_len)
        k.box(size, p, rot=rot, mat="steel", name=f"{name}_b{i}")
    # 出气口（切向）
    ex = c[0] + r * 0.34
    k.pipe([(ex, c[1], c[2] + r * 0.72), (ex, c[1], c[2] + r * 1.55)], r * 0.30,
           mat="body", name=name + "_out")
    k.flange(r * 0.44, (ex, c[1], c[2] + r * 1.57), axis=(0, 0, 1), mat="steel",
             name=name + "_ofl", n_bolts=8)
    k.pipe([(c[0], c[1], c[2] + r * 0.92), (ex, c[1], c[2] + r * 0.92)], r * 0.30,
           mat="body", name=name + "_elb")
    # 底座
    k.box((r * 1.6, r * 1.2, 0.09), (c[0], c[1], c[2] - r * 1.05), mat="dark",
          name=name + "_base")
    return k


def fan_axial(k, c, r=0.34, L=0.5, axis=(1, 0, 0), name="afan", blades=7):
    """轴流风机：圆筒 + 叶轮 + 两端法兰 + 电机。"""
    k.tube(r, r * 0.90, L, c, axis=axis, mat="body", name=name)
    for s in (-1, 1):
        p = (c[0] + axis[0] * s * L / 2, c[1] + axis[1] * s * L / 2,
             c[2] + axis[2] * s * L / 2)
        k.flange(r * 1.10, p, axis=axis, thick=0.05, mat="steel",
                 name=f"{name}_fl{s}", n_bolts=10)
    # 叶轮
    k.cyl(r * 0.14, 0.14, c, axis=axis, mat="dark", name=name + "_hub", verts=20)
    for i in range(blades):
        a = TAU * i / blades
        if abs(axis[0]) > 0.5:
            p = (c[0], c[1] + r * 0.45 * math.cos(a), c[2] + r * 0.45 * math.sin(a))
            rot = (-a, 0, 0)
            size = (0.05, r * 0.62, 0.12)
        else:
            p = (c[0] + r * 0.45 * math.cos(a), c[1], c[2] + r * 0.45 * math.sin(a))
            rot = (0, a, 0)
            size = (r * 0.62, 0.05, 0.12)
        k.box(size, p, rot=rot, mat="shell", name=f"{name}_bl{i}")
    return k


# ============ 阀类：专用 ============

def gate_valve(k, c, axis=(1, 0, 0), r=0.26, L=0.6, wheel=True, name="gv"):
    valve_body(k, c, axis=axis, r=r, L=L, name=name)
    z = c[2] + r * 0.88
    bh = r * 1.15
    valve_bonnet(k, (c[0], c[1], z), h=bh, r=r * 0.45, name=name + "_bn")
    if wheel:
        # 手轮压在阀盖顶面（z+bh）上，不能凭感觉给 1.45r —— 那样会浮在半空
        handwheel(k, (c[0], c[1], z + bh * 0.97), R=r * 0.66, name=name + "_wh")
    return k


def ball_valve(k, c, axis=(1, 0, 0), r=0.24, L=0.52, lever=True, name="bv"):
    k.sphere(r * 1.02, c, mat="body", name=name + "_ball", segs=24, rings=14)
    for s in (-1, 1):
        p = (c[0] + axis[0] * s * L / 2, c[1] + axis[1] * s * L / 2,
             c[2] + axis[2] * s * L / 2)
        k.cyl(r * 0.70, L * 0.30, p, axis=axis, mat="body", name=f"{name}_n{s}", verts=24)
        q = (c[0] + axis[0] * s * (L / 2 + L * 0.13),
             c[1] + axis[1] * s * (L / 2 + L * 0.13),
             c[2] + axis[2] * s * (L / 2 + L * 0.13))
        k.flange(r, q, axis=axis, mat="steel", name=f"{name}_fl{s}", n_bolts=8)
    if lever:
        k.cyl(0.05, r * 0.5, (c[0], c[1], c[2] + r * 1.25), mat="steel",
              name=name + "_stem", verts=12)
        k.box((0.44, 0.05, 0.035), (c[0] + 0.14, c[1], c[2] + r * 1.50),
              mat="accent", name=name + "_lever")
    return k


def butterfly_valve(k, c, axis=(1, 0, 0), r=0.28, L=0.24, name="btv"):
    k.tube(r, r * 0.90, L, c, axis=axis, mat="body", name=name)
    for s in (-1, 1):
        p = (c[0] + axis[0] * s * L / 2, c[1] + axis[1] * s * L / 2,
             c[2] + axis[2] * s * L / 2)
        k.flange(r * 1.12, p, axis=axis, thick=0.05, mat="steel",
                 name=f"{name}_fl{s}", n_bolts=10)
    # 阀板（斜置椭圆盘）
    k.cyl(r * 0.88, 0.045, c, axis=(axis[1], axis[0], axis[2]), mat="steel",
          name=name + "_disc", verts=28)
    k.cyl(0.045, r * 1.05, (c[0], c[1], c[2] + r * 0.75), mat="steel",
          name=name + "_stem", verts=12)
    actuator(k, (c[0], c[1], c[2] + r * 1.05), r=r * 0.52, h=r * 1.0,
             name=name + "_act")
    return k


def check_valve(k, c, axis=(1, 0, 0), r=0.26, L=0.5, name="cv"):
    k.revolve([(r * 0.9, -L / 2), (r, -L * 0.1), (r, L * 0.1), (r * 0.9, L / 2)],
              c=c, axis=axis, mat="body", name=name)
    for s in (-1, 1):
        p = (c[0] + axis[0] * s * L / 2, c[1] + axis[1] * s * L / 2,
             c[2] + axis[2] * s * L / 2)
        k.flange(r * 1.05, p, axis=axis, thick=0.05, mat="steel",
                 name=f"{name}_fl{s}", n_bolts=8)
    # 顶部检修盖
    k.cyl(r * 0.42, 0.06, (c[0], c[1], c[2] + r * 0.95), mat="steel",
          name=name + "_cap", verts=24)
    k.flange(r * 0.52, (c[0], c[1], c[2] + r * 1.02), axis=(0, 0, 1), thick=0.04,
             mat="steel", name=name + "_cfl", n_bolts=6)
    return k


# ============ 仪表 ============

def gauge(k, c, r=0.28, axis=(0, 1, 0), name="gauge", stem=0.16):
    """压力表：表壳 + 表圈 + 刻度指针 + 接管。"""
    k.cyl(r, 0.10, c, axis=axis, mat="shell", name=name, verts=32)
    p = (c[0] + axis[0] * 0.06, c[1] + axis[1] * 0.06, c[2] + axis[2] * 0.06)
    k.torus(r * 0.94, 0.028, p, axis=axis, mat="steel", name=name + "_rim",
            major=32, minor=8)
    k.cyl(r * 0.08, 0.11, p, axis=axis, mat="dark", name=name + "_hub", verts=12)
    # 指针
    if abs(axis[1]) > 0.5:
        k.box((r * 0.62, 0.02, 0.035), (c[0] + r * 0.26, c[1] - axis[1] * 0.07, c[2]),
              rot=(0, 0, math.radians(-32)), mat="accent", name=name + "_nd")
    else:
        k.box((r * 0.62, 0.035, 0.02), (c[0] + r * 0.26, c[1], c[2] + 0.08),
              rot=(0, 0, math.radians(-32)), mat="accent", name=name + "_nd")
    # 接管
    k.pipe([(c[0], c[1], c[2] - r * 0.9), (c[0], c[1], c[2] - r * 0.9 - stem)],
           r * 0.13, mat="steel", name=name + "_st")
    return k


def transmitter(k, c, name="tx"):
    """变送器：表头 + 支架 + 过程接口。"""
    k.cyl(0.16, 0.16, (c[0], c[1], c[2] + 0.30), axis=(0, 1, 0), mat="shell",
          name=name + "_head", verts=24)
    k.box((0.10, 0.10, 0.30), (c[0], c[1], c[2] + 0.13), mat="steel",
          name=name + "_brk")
    k.cyl(0.05, 0.18, (c[0], c[1], c[2] - 0.02), mat="steel", name=name + "_nipple",
          verts=14)
    k.flange(0.10, (c[0], c[1], c[2] - 0.12), axis=(0, 0, 1), thick=0.03,
             mat="steel", name=name + "_fl", n_bolts=6)
    k.box((0.09, 0.09, 0.07), (c[0] + 0.14, c[1], c[2] + 0.36), mat="dark",
          name=name + "_jbox")
    return k


def flowmeter(k, c, axis=(1, 0, 0), r=0.24, L=0.46, name="fm"):
    """电磁流量计：测量管 + 两侧法兰 + 表头。"""
    k.cyl(r, L, c, axis=axis, mat="body", name=name, verts=32)
    for s in (-1, 1):
        p = (c[0] + axis[0] * s * L / 2, c[1] + axis[1] * s * L / 2,
             c[2] + axis[2] * s * L / 2)
        k.flange(r * 1.42, p, axis=axis, thick=0.055, mat="steel",
                 name=f"{name}_fl{s}", n_bolts=10)
    k.cyl(r * 0.62, 0.09, (c[0], c[1], c[2] + r * 1.02), mat="dark",
          name=name + "_neck", verts=20)
    k.box((0.34, 0.24, 0.14), (c[0], c[1], c[2] + r * 1.16), mat="shell",
          name=name + "_head")
    k.box((0.14, 0.02, 0.09), (c[0], c[1] - 0.13, c[2] + r * 1.16), mat="accent",
          name=name + "_disp")
    return k


# ============ 输送 / 机架 ============

def belt_conveyor(k, c, L=2.0, W=0.5, h=0.72, name="bc", legs=3):
    """皮带输送机：长机架 + 皮带 + 两端滚筒 + 托辊 + 支腿。"""
    k.box((L, W, 0.06), (c[0], c[1], c[2] + h), mat="shell", name=name + "_belt")
    for s in (-1, 1):
        x = c[0] + s * L / 2
        k.cyl(W / 2, 0.08, (x, c[1], c[2] + h), axis=(0, 1, 0), mat="steel",
              name=f"{name}_pul{s}", verts=24)
        k.box((0.10, W * 1.04, h * 0.94), (x, c[1], c[2] + h * 0.52), mat="dark",
              name=f"{name}_post{s}")
    # 托辊
    n = 7
    for i in range(n):
        x = c[0] - L / 2 + L * (i + 0.5) / n
        k.cyl(0.05, W * 0.94, (x, c[1], c[2] + h - 0.09), axis=(0, 1, 0),
              mat="steel", name=f"{name}_id{i}", verts=12)
    # 支腿
    for i in range(legs):
        x = c[0] - L / 2 + L * (i + 0.5) / legs
        for s in (-1, 1):
            k.box((0.07, 0.07, h * 0.92), (x, c[1] + s * W * 0.42, c[2] + h * 0.46),
                  mat="dark", name=f"{name}_lg{i}{s}")
    return k


def roller_conveyor(k, c, L=2.0, W=0.5, h=0.7, name="rc", n=9):
    for i in range(n):
        x = c[0] - L / 2 + L * (i + 0.5) / n
        k.cyl(0.055, W, (x, c[1], c[2] + h), axis=(0, 1, 0), mat="steel",
              name=f"{name}_r{i}", verts=12)
    for s in (-1, 1):
        k.box((L, 0.06, 0.10), (c[0], c[1] + s * W / 2, c[2] + h - 0.13),
              mat="dark", name=f"{name}_rail{s}")
        for i in range(3):
            x = c[0] - L / 2 + L * (i + 0.5) / 3
            k.box((0.06, 0.06, h), (x, c[1] + s * W / 2, c[2] + h / 2),
                  mat="dark", name=f"{name}_lg{i}{s}")
    return k


def screw_conveyor(k, c, L=2.0, r=0.18, h=0.55, name="sc"):
    k.tube(r * 1.15, r * 1.05, L, (c[0], c[1], c[2] + h), axis=(1, 0, 0),
           mat="shell", name=name)
    k.cyl(r * 0.16, L * 0.96, (c[0], c[1], c[2] + h), axis=(1, 0, 0), mat="steel",
          name=name + "_shaft", verts=16)
    # 螺旋叶片：沿轴向的螺旋带（用倾斜薄板近似一圈圈）
    n = 10
    for i in range(n):
        x = c[0] - L * 0.45 + L * 0.9 * i / (n - 1)
        k.cyl(r * 1.0, 0.03, (x, c[1], c[2] + h), axis=(1, 0, 0), mat="steel",
              name=f"{name}_fl{i}", verts=20)
    motor(k, (c[0] - L * 0.5 - 0.16, c[1], c[2] + h), axis=(1, 0, 0), r=0.13,
          L=0.26, fins=4, name=name + "_m")
    for i in range(3):
        x = c[0] - L / 2 + L * (i + 0.5) / 3
        k.box((0.07, 0.07, h), (x, c[1], c[2] + h / 2), mat="dark",
              name=f"{name}_lg{i}")
    return k


def bucket_elevator(k, c, h=1.6, w=0.42, d=0.30, name="be"):
    k.box((w, d, h), (c[0], c[1], c[2] + h / 2), mat="shell", name=name)
    for s in (-1, 1):
        k.cyl(w * 0.5, 0.07, (c[0], c[1] + s * d * 0.52, c[2] + h), axis=(0, 1, 0),
              mat="steel", name=f"{name}_hd{s}", verts=24)
    for i in range(6):
        z = c[2] + h * (i + 0.6) / 6.4
        k.box((w * 0.72, 0.06, 0.10), (c[0], c[1] - d * 0.55, z), mat="accent",
              name=f"{name}_bk{i}")
    k.box((w * 1.3, d * 1.3, 0.09), (c[0], c[1], c[2] + 0.045), mat="dark",
          name=name + "_base")
    return k


def cabinet(k, c, w=0.7, d=0.45, h=1.3, name="cab"):
    """控制柜：柜体 + 柜门缝 + 底座 + 顶檐。"""
    k.box((w, d, h), (c[0], c[1], c[2] + h / 2), mat="shell", name=name)
    k.box((w * 1.04, d * 1.04, 0.06), (c[0], c[1], c[2] + h + 0.03), mat="dark",
          name=name + "_top")
    k.box((w * 1.02, d * 1.02, 0.08), (c[0], c[1], c[2] + 0.04), mat="dark",
          name=name + "_btm")
    k.box((w * 0.86, 0.02, h * 0.62), (c[0], c[1] - d / 2 - 0.011, c[2] + h * 0.52),
          mat="accent", name=name + "_door")
    return k


def machine_frame(k, c, sx, sy, sz, name="mf"):
    """机床/设备机身：箱体 + 底座 + 顶部工作台。"""
    k.box((sx, sy, sz), (c[0], c[1], c[2] + sz / 2), mat="body", name=name)
    k.box((sx * 1.08, sy * 1.08, 0.10), (c[0], c[1], c[2] + 0.05), mat="dark",
          name=name + "_btm")
    k.box((sx * 0.92, sy * 0.92, 0.055), (c[0], c[1], c[2] + sz + 0.03),
          mat="steel", name=name + "_tbl")
    return k


def guard_rail(k, c, sx, sy, h=0.3, name="gr", n=4):
    """防护围栏（矩形）。"""
    for i in range(n + 1):
        x = c[0] - sx / 2 + sx * i / n
        for s in (-1, 1):
            k.cyl(0.014, h, (x, c[1] + s * sy / 2, c[2] + h / 2), mat="steel",
                  name=f"{name}p{i}{s}", verts=6)
    for s in (-1, 1):
        k.cyl(0.014, sx, (c[0], c[1] + s * sy / 2, c[2] + h), axis=(1, 0, 0),
              mat="steel", name=f"{name}h{s}", verts=6)
    return k


def pallet(k, c, w=0.5, d=0.4, h=0.12, name="pal"):
    k.box((w, d, h), (c[0], c[1], c[2] + h / 2), mat="accent", name=name)
    return k


def robot_arm(k, c, name="arm", h=0.9, reach=0.6):
    """码垛机器人：底座 + 转台 + 大臂 + 小臂 + 手腕。"""
    k.cyl(0.20, 0.12, (c[0], c[1], c[2] + 0.06), mat="dark", name=name + "_base",
          verts=24)
    k.cyl(0.14, 0.22, (c[0], c[1], c[2] + 0.23), mat="shell", name=name + "_turn",
          verts=20)
    top = c[2] + 0.34
    k.beam = None
    beam(k, (c[0], c[1], top), (c[0] + reach * 0.35, c[1], top + h * 0.55), 0.11,
         mat="body", name=name + "_up")
    beam(k, (c[0] + reach * 0.35, c[1], top + h * 0.55),
         (c[0] + reach, c[1], top + h * 0.42), 0.09, mat="body", name=name + "_lo")
    k.sphere(0.06, (c[0] + reach, c[1], top + h * 0.42), mat="dark",
             name=name + "_wr", segs=16, rings=10)
    k.box((0.10, 0.16, 0.05), (c[0] + reach, c[1], top + h * 0.42 - 0.06),
          mat="steel", name=name + "_gr")
    return k
