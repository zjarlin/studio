"""scada-resource 流体设备模块：pump / valve / pipe，共 31 件。

遵循管线：只使用 kit.py 图元与 lib.py 装配件，新增装配逻辑写在本文件，
不改 kit.py / lib.py / run.py。建模坐标系 Z 向上，finish() 自动把长边
归一化到 2.0、底面归零、XY 居中；无需手动缩放。

命名：含 `bolt` / `_b` / `fin` 的零件不进入等轴测 SVG（避免线稿碎裂），
但保留在 GLB。螺栓圈、散热筋、垫片均按此命名。
"""

import math
from mathutils import Vector
from kit import Kit
import lib

TAU = 2 * math.pi

# ---------------------------------------------------------------- 小工具（本文件私有）

def _arc_pts(start, tangent, normal, bend_r, sweep_deg, n):
    """沿圆弧中心线采样 n+1 个点（start 为 theta=0 点，normal 指向圆弧中心）。"""
    t = Vector(tangent).normalized()
    nr = Vector(normal).normalized()
    C = Vector(start) + bend_r * nr
    out = []
    for i in range(n + 1):
        th = math.radians(sweep_deg) * i / n
        out.append(tuple(C + bend_r * ((-math.cos(th)) * nr + math.sin(th) * t)))
    return out


def _arc_pipe(k, pts, r, mat, name, verts=16):
    """把中心线点序连成光滑弯管（相邻两点间一段圆柱）。"""
    for i in range(len(pts) - 1):
        p0 = Vector(pts[i]); p1 = Vector(pts[i + 1])
        d = p1 - p0
        k.cyl(r, d.length, tuple((p0 + p1) / 2), axis=tuple(d), mat=mat,
              name=f"{name}_{i}", verts=verts)


def _straight(k, p0, p1, r, mat, name, verts=16):
    p0 = Vector(p0); p1 = Vector(p1)
    d = p1 - p0
    k.cyl(r, d.length, tuple((p0 + p1) / 2), axis=tuple(d), mat=mat,
          name=name, verts=verts)


def _weld_ring(k, c, axis, r, name="weld"):
    """管端对接处的 accent 焊缝圈（斜接弯头用，可见，不带 _b/bolt/fin）。"""
    k.torus(r, r * 0.28, tuple(c), axis=axis, mat="accent", name=name,
            major=24, minor=8)


def _end_flanges(k, c, axis, r, halfL, name, n_bolts=8):
    ax = Vector(axis).normalized()
    for s in (-1, 1):
        p = tuple(Vector(c) + ax * s * halfL)
        k.flange(r * 1.12, p, axis=tuple(ax), thick=0.05, mat="steel",
                 name=f"{name}_fl{s}", n_bolts=n_bolts)


def _base_and_feet(k, sx, sy, name="base", z=0.22):
    """地脚底架：整块底板，**顶面正好在 z**，四角地脚垫压在顶面上。

    旧版是 0.10 薄板 + 高 0.20 的方脚，脚顶比板面高 0.10，泵坐上去必然悬空。
    现在基准面唯一（z），下面所有 seat()/motor(base=)/pump_volute(base=) 都对齐它。
    """
    lib.plinth(k, sx, sy, z_top=z, mat="dark", name=name, c=(sx / 2, 0))

BASE_Z = 0.22          # 泵组统一基准面（底架顶面）

def _pump_on_base(k, r, axis_z, name="volute", **kw):
    """把泵壳压到基准面上，返回泵壳中心高度。"""
    lib.pump_volute(k, (kw.pop("x", 0.0), 0.0, axis_z), axis=(1, 0, 0), r=r,
                    base=BASE_Z, name=name, **kw)
    return axis_z


def _rotate_y(vec, deg):
    """绕 Y 轴旋转向量（用于给斜接/反向弯头改朝向）。"""
    a = math.radians(deg)
    x, y, z = vec
    return (x * math.cos(a) + z * math.sin(a), y, -x * math.sin(a) + z * math.cos(a))


# ================================================================ PUMP (11)

def smooth_pump_casing():
    """光面泵壳：只到蜗壳本体 + 进出口，没有电机与底座（检修备件视角）。"""
    k = Kit("光面泵壳")
    r, th = 0.50, 0.40
    c = (0.0, 0.0, 0.62)
    # 蜗壳圆盘：外缘是光滑的圆（不是带凸台的铸件）
    k.cyl(r, th, c, axis=(1, 0, 0), mat="body", name="casing", verts=44)
    # 前盖（薄盘，带密封环槽）
    k.cyl(r * 0.98, 0.055, (0.22, 0, 0.62), axis=(1, 0, 0), mat="shell",
          name="cover", verts=40)
    k.torus(r * 0.72, 0.018, (0.255, 0, 0.62), axis=(1, 0, 0), mat="accent",
            name="oring", major=28, minor=6)
    k.torus(r * 0.30, 0.020, (0.255, 0, 0.62), axis=(1, 0, 0), mat="steel",
            name="hub_ring", major=20, minor=6)
    # 切向出口
    k.pipe([(0.20, 0, 0.62 + r * 0.80), (0.20, 0, 0.62 + r * 1.45)],
           r * 0.24, mat="body", name="outlet")
    k.flange(r * 0.36, (0.20, 0, 0.62 + r * 1.47), axis=(0, 0, 1), thick=0.045,
             mat="steel", name="ofl", n_bolts=8)
    # 轴向吸入
    k.cyl(r * 0.30, 0.24, (0.34, 0, 0.62), axis=(1, 0, 0), mat="body",
          name="inlet", verts=26)
    k.flange(r * 0.48, (0.47, 0, 0.62), axis=(1, 0, 0), thick=0.045,
             mat="steel", name="ifl", n_bolts=8)
    # 后侧轴承座（无电机）
    k.cyl(r * 0.26, 0.16, (-0.28, 0, 0.62), axis=(1, 0, 0), mat="dark",
          name="bearing", verts=20)
    return k


def acid_dosing_centrifugal_pump():
    """加酸搅拌离心泵：紧凑型卧式，蜗壳 + 小电机 + 底座，带搅拌/加药口。"""
    k = Kit("加酸搅拌离心泵")
    x0, xm = 0.0, 1.25
    _base_and_feet(k, 2.45, 0.62, name="base")
    lib.pump_volute(k, (x0, 0.0, 0.58), axis=(1, 0, 0), r=0.36, th=0.30,
                    name="volute", base=BASE_Z)
    # 加药/搅拌接管：根部必须埋进泵壳（壳顶 = 0.58 + r = 0.94），
    # 旧版从 0.88 起、且壳顶在 0.94，中间那 0.06 的缝在等轴测图里非常明显。
    dose_z0 = 0.58 + 0.36 - 0.06          # 壳顶下方 60mm，确保相交
    k.cyl(0.10, 0.34, (x0 + 0.10, 0.0, dose_z0 + 0.17), axis=(0, 0, 1),
          mat="body", name="dose")
    k.flange(0.16, (x0 + 0.10, 0.0, dose_z0 + 0.34), axis=(0, 0, 1),
             mat="steel", name="dose_fl", n_bolts=6)
    lib.motor(k, (xm, 0.0, 0.58), axis=(1, 0, 0), r=0.20, L=0.44, fins=6,
              name="motor", base=BASE_Z)
    return k


def chemical_process_pump():
    """化工流程泵：标准卧式离心泵，蜗壳 + 电机 + 通用底座（skid）。"""
    k = Kit("化工流程泵")
    x0, xm = 0.0, 1.30
    _base_and_feet(k, 2.85, 0.80, name="skid")
    lib.pump_volute(k, (x0, 0.0, 0.66), axis=(1, 0, 0), r=0.44, th=0.38,
                    name="volute", base=BASE_Z)
    lib.motor(k, (xm, 0.0, 0.66), axis=(1, 0, 0), r=0.24, L=0.52, fins=8,
              name="motor", base=BASE_Z)
    return k


def single_stage_end_suction_pump():
    """单级单吸离心泵：单级叶轮（一只蜗壳），端吸 + 切向吐出，带联轴器护罩。"""
    k = Kit("单级单吸离心泵")
    x0, xm = 0.0, 1.30
    _base_and_feet(k, 2.60, 0.70, name="base")
    lib.pump_volute(k, (x0, 0.0, 0.62), axis=(1, 0, 0), r=0.40, th=0.36,
                    name="volute", base=BASE_Z)
    # 联轴器护罩（泵与电机之间，端面鼓形罩）+ 护罩托架
    k.cyl(0.19, 0.22, (x0 - 0.34, 0.0, 0.62), axis=(1, 0, 0), mat="accent",
          name="cguard", verts=28)
    lib.seat(k, (x0 - 0.34, 0.0), BASE_Z, 0.62 - 0.19, 0.16, 0.26,
             name="cguard_ped")
    lib.motor(k, (xm, 0.0, 0.62), axis=(1, 0, 0), r=0.22, L=0.48, fins=8,
              name="motor", base=BASE_Z)
    return k


def horizontal_multistage_pump():
    """卧式多级离心泵：沿轴串接多个圆盘级（lib.pump_stage_stack），两端泵壳。"""
    k = Kit("卧式多级离心泵")
    x0, xm = 0.0, 2.35
    _base_and_feet(k, 3.30, 0.72, name="base")
    # 两端泵壳盖（把级堆夹在中间）
    lib.pump_volute(k, (x0, 0.0, 0.66), axis=(1, 0, 0), r=0.38, th=0.34,
                    name="in_volute", base=BASE_Z)
    lib.pump_volute(k, (x0 + 1.75, 0.0, 0.66), axis=(-1, 0, 0), r=0.38, th=0.34,
                    name="out_volute", base=BASE_Z)
    # 多级圆盘级堆（沿 X 轴串接，5 级）
    lib.pump_stage_stack(k, (x0 + 0.87, 0.0, 0.66), axis=(1, 0, 0),
                         r=0.30, n=5, pitch=0.20, name="stage")
    lib.motor(k, (xm, 0.0, 0.66), axis=(1, 0, 0), r=0.24, L=0.50, fins=8,
              name="motor", base=BASE_Z)
    # 级堆底下的托架（级盘 r=0.30 坐不到基准面）
    lib.seat(k, (x0 + 0.87, 0.0), BASE_Z, 0.66 - 0.30, 1.20, 0.34, name="stage_ped")
    return k


def horizontal_canned_motor_pump():
    """卧式屏蔽泵：泵与电机一体、无联轴器，机壳带屏蔽套筒环。"""
    k = Kit("卧式屏蔽泵")
    xp, xc = 0.0, 1.45
    _base_and_feet(k, 2.90, 0.66, name="base")
    # 泵端（小型蜗壳）
    lib.pump_volute(k, (xp, 0.0, 0.60), axis=(1, 0, 0), r=0.30, th=0.28,
                    name="pump_end", base=BASE_Z)
    # 屏蔽套筒环：围绕轴的长筒（泵与电机之间，无缝隙一体）
    k.cyl(0.155, 1.05, (xc - 0.05, 0.0, 0.60), axis=(1, 0, 0), mat="steel",
          name="sleeve", verts=30)
    lib.seat(k, (xc - 0.05, 0.0), BASE_Z, 0.60 - 0.155, 0.40, 0.34,
             name="sleeve_ped")
    # 套筒两端的环板
    for s in (-1, 1):
        k.cyl(0.17, 0.04, (xc - 0.05 + s * 0.52, 0.0, 0.60), axis=(1, 0, 0),
              mat="steel", name=f"sleeve_end{s}", verts=24)
    # 电机（与泵一体，中间无联轴器间隙）
    lib.motor(k, (xc, 0.0, 0.60), axis=(1, 0, 0), r=0.22, L=0.62, fins=8,
              name="motor", base=BASE_Z)
    return k


def horizontal_vortex_pump():
    """卧式漩涡泵：泵壳比蜗壳窄而扁，叶轮外径小，整体矮小。"""
    k = Kit("卧式漩涡泵")
    x0, xm = 0.0, 1.15
    _base_and_feet(k, 2.20, 0.55, name="base", z=0.12)
    # 漩涡泵壳：半径小、厚度薄（窄而扁）
    k.cyl(0.26, 0.24, (x0, 0.0, 0.52), axis=(1, 0, 0), mat="body",
          name="volute", verts=30)
    lib.seat(k, (x0, 0.0), 0.12, 0.52 - 0.26, 0.30, 0.34, name="volute_ped")
    k.cyl(0.22, 0.05, (x0 - 0.14, 0.0, 0.52), axis=(1, 0, 0), mat="steel",
          name="cover", verts=24)
    k.cyl(0.12, 0.20, (x0 + 0.18, 0.0, 0.52), axis=(1, 0, 0), mat="body",
          name="outlet", verts=20)
    lib.motor(k, (xm, 0.0, 0.52), axis=(1, 0, 0), r=0.17, L=0.40, fins=6,
              name="motor", base=0.12)
    return k


def horizontal_pump_body():
    """卧式泵体：只有泵壳本体（蜗壳 + 前盖 + 两端接管口），无电机无底座。"""
    k = Kit("卧式泵体")
    r, th = 0.48, 0.44
    c = (0.0, 0.0, 0.60)
    # 蜗壳：旋转体做出真正的蜗形断面（沿轴变径，不是等径圆筒）
    k.revolve([(r * 0.55, -th / 2), (r * 0.92, -th * 0.30), (r, 0.0),
               (r * 0.92, th * 0.30), (r * 0.55, th / 2)],
              c=c, axis=(1, 0, 0), mat="body", name="volute", segs=40)
    # 前盖 + 螺栓圈
    k.flange(r * 0.86, (th / 2 + 0.03, 0, 0.60), axis=(1, 0, 0), thick=0.05,
             mat="steel", name="cover", n_bolts=12)
    # 后盖
    k.cyl(r * 0.60, 0.06, (-th / 2 - 0.03, 0, 0.60), axis=(1, 0, 0),
          mat="steel", name="back", verts=28)
    # 切向出口接管
    k.pipe([(0.18, 0, 0.60 + r * 0.82), (0.18, 0, 0.60 + r * 1.40)],
           r * 0.26, mat="body", name="outlet")
    k.flange(r * 0.40, (0.18, 0, 0.60 + r * 1.42), axis=(0, 0, 1), thick=0.045,
             mat="steel", name="ofl", n_bolts=8)
    # 轴向吸入接管
    k.cyl(r * 0.34, 0.28, (th / 2 + 0.16, 0, 0.60), axis=(1, 0, 0), mat="body",
          name="inlet", verts=28)
    k.flange(r * 0.52, (th / 2 + 0.31, 0, 0.60), axis=(1, 0, 0), thick=0.045,
             mat="steel", name="ifl", n_bolts=8)
    return k


def horizontal_magnetic_drive_pump():
    """卧式磁力驱动泵：泵与电机之间有磁性联轴器圆盘，无轴封。"""
    k = Kit("卧式磁力驱动泵")
    x0, xm = 0.0, 1.55
    _base_and_feet(k, 2.85, 0.70, name="base")
    lib.pump_volute(k, (x0, 0.0, 0.64), axis=(1, 0, 0), r=0.40, th=0.36,
                    name="volute", base=BASE_Z)
    # 磁性联轴器圆盘（泵与电机之间的一大片扁圆盘，无轴封）
    k.cyl(0.27, 0.07, (x0 + 0.62, 0.0, 0.64), axis=(1, 0, 0), mat="accent",
          name="mag_disc", verts=32)
    lib.seat(k, (x0 + 0.62, 0.0), BASE_Z, 0.64 - 0.27, 0.14, 0.30,
             name="mag_ped")
    k.cyl(0.20, 0.07, (x0 + 0.62, 0.0, 0.64), axis=(1, 0, 0), mat="steel",
          name="mag_inner", verts=28)
    lib.motor(k, (xm, 0.0, 0.64), axis=(1, 0, 0), r=0.22, L=0.50, fins=8,
              name="motor", base=BASE_Z)
    return k


def vertical_multistage_pump():
    """立式多级泵：竖向，沿轴串接多个圆盘级，顶部电机，顶吐出/底吸入。（GLB）"""
    k = Kit("立式多级泵")
    # 竖向泵壳
    k.cyl(0.36, 1.55, (0.0, 0.0, 0.775), axis=(0, 0, 1), mat="body",
          name="casing", verts=34)
    # 底部吸入口
    k.cyl(0.16, 0.30, (0.0, 0.0, 0.175), axis=(0, 0, 1), mat="body",
          name="suction", verts=24)
    k.flange(0.24, (0.0, 0.0, 0.025), axis=(0, 0, 1), mat="steel",
             name="suction_fl", n_bolts=8)
    # 多级圆盘级堆（沿 Z 轴串接，6 级）
    lib.pump_stage_stack(k, (0.0, 0.0, 0.775), axis=(0, 0, 1),
                         r=0.30, n=6, pitch=0.22, name="stage")
    # 顶部吐出
    k.pipe([(0.0, 0.0, 1.55), (0.0, 0.0, 1.95)], 0.14, mat="body",
           name="discharge")
    k.flange(0.22, (0.0, 0.0, 1.99), axis=(0, 0, 1), mat="steel",
             name="dis_fl", n_bolts=8)
    # 顶部电机
    lib.motor(k, (0.0, 0.0, 2.35), axis=(0, 0, 1), r=0.26, L=0.55, fins=10,
              name="motor")
    return k


def submersible_sewage_pump():
    """潜水排污泵：竖直细长，底部带切割叶轮的进水口，顶部提手。（GLB）"""
    k = Kit("潜水排污泵")
    # 竖向电机筒（主体，细长）
    k.cyl(0.21, 1.75, (0.0, 0.0, 0.925), axis=(0, 0, 1), mat="body",
          name="motor_housing", verts=30)
    k.cyl(0.235, 0.06, (0.0, 0.0, 1.845), axis=(0, 0, 1), mat="steel",
          name="top_cap", verts=28)
    # 底部进水口与切割叶轮（几片放射状切割刀）
    k.cyl(0.26, 0.14, (0.0, 0.0, 0.07), axis=(0, 0, 1), mat="body",
          name="intake", verts=26)
    for i in range(6):
        a = TAU * i / 6
        k.box((0.05, 0.14, 0.03),
              (0.175 * math.cos(a), 0.175 * math.sin(a), 0.07),
              rot=(0, 0, a), mat="steel", name=f"cutter{i}")
    # 顶部提手（拱形）
    k.pipe([(0.0, -0.22, 1.88), (0.0, -0.22, 2.05), (0.22, -0.22, 2.05),
            (0.22, -0.22, 1.88)], 0.022, mat="dark", name="handle", verts=10)
    # 侧面吊装环/出液口
    k.cyl(0.10, 0.30, (0.28, 0.0, 1.50), axis=(1, 0, 0), mat="body",
          name="outlet", verts=20)
    return k


# ================================================================ VALVE (11)

def three_way_plug_valve():
    """三通旋塞阀：T 型阀体（两进一出），中间锥形塞 + 手柄。"""
    k = Kit("三通旋塞阀")
    c = (0.0, 0.0, 0.45)
    # T 型阀体（中段筒 + 三个法兰端口：左右沿 X，上方沿 Z）
    # 支管根部必须插进主管外壁（主管半径 0.26），旧版从 +0.09 起 → 中间一圈空
    k.cyl(0.26, 0.72, c, axis=(1, 0, 0), mat="body", name="body", verts=30)
    k.cyl(0.20, 0.52, (c[0], c[1], c[2] + 0.52 / 2 - 0.06), axis=(0, 0, 1),
          mat="body", name="branch", verts=26)
    _end_flanges(k, c, (1, 0, 0), 0.26, 0.36, name="body")
    k.flange(0.22, (c[0], c[1], c[2] + 0.52 - 0.06), axis=(0, 0, 1),
             mat="steel", name="branch_fl", n_bolts=6)
    # 锥形塞（中间，朝 X 的圆锥塞）
    k.cyl(0.20, 0.40, c, axis=(1, 0, 0), r2=0.02, mat="steel", name="plug", verts=24)
    # 手柄：从支管法兰顶面竖起（0.46 起），顶端压一块握把
    h0 = c[2] + 0.46 - 0.06
    k.cyl(0.018, 0.36, (c[0], c[1], h0 + 0.18), axis=(0, 0, 1), mat="dark",
          name="handle", verts=12)
    k.box((0.22, 0.05, 0.045), (c[0] + 0.08, c[1], h0 + 0.36),
          mat="accent", name="handle_grip")
    return k


def three_way_valve():
    """三通阀门：T 型阀体 + 三个法兰端口，无塞、无手柄（纯阀体）。"""
    k = Kit("三通阀门")
    c = (0.0, 0.0, 0.45)
    k.cyl(0.26, 0.72, c, axis=(1, 0, 0), mat="body", name="body", verts=30)
    k.cyl(0.20, 0.52, (c[0], c[1], c[2] + 0.52 / 2 - 0.06), axis=(0, 0, 1),
          mat="body", name="branch", verts=26)
    _end_flanges(k, c, (1, 0, 0), 0.26, 0.36, name="body")
    k.flange(0.22, (c[0], c[1], c[2] + 0.52 - 0.06), axis=(0, 0, 1),
             mat="steel", name="branch_fl", n_bolts=6)
    return k


def minimum_flow_valve():
    """最小流量阀：主路 + 旁路三通 + 调节头（顶部执行器）。"""
    k = Kit("最小流量阀")
    # 主路（水平，左-右）
    _straight(k, (-0.75, 0.0, 0.45), (-0.28, 0.0, 0.45), 0.14, "body", "main_a")
    _straight(k, (0.28, 0.0, 0.45), (0.75, 0.0, 0.45), 0.14, "body", "main_b")
    k.flange(0.20, (-0.75, 0.0, 0.45), axis=(1, 0, 0), mat="steel",
             name="main_fl_a", n_bolts=6)
    k.flange(0.20, (0.75, 0.0, 0.45), axis=(1, 0, 0), mat="steel",
             name="main_fl_b", n_bolts=6)
    # 阀体（中段，主路两端之间）
    k.cyl(0.20, 0.56, (0.0, 0.0, 0.45), axis=(1, 0, 0), mat="body",
          name="vbody", verts=26)
    # 旁路：从主路中心起，绕到阀体顶再接回（管端插进主管，不留缝）
    k.pipe([(-0.28, 0.0, 0.45), (-0.28, 0.0, 0.82), (0.28, 0.0, 0.82),
            (0.28, 0.0, 0.45)], 0.085, mat="body", name="bypass")
    # 调节头：颈部插进旁路水平段
    lib.actuator(k, (0.0, 0.0, 0.82 - 0.06), r=0.13, h=0.30, name="adj_head")
    return k


def sanitary_pneumatic_control_valve():
    """卫生级气动调节阀：卡箍快装端口 + 不锈钢气动执行头（lib.actuator）。"""
    k = Kit("卫生级气动调节阀")
    c = (0.0, 0.0, 0.42)
    # 阀体（短筒，卫生级光面）
    k.cyl(0.20, 0.42, c, axis=(1, 0, 0), mat="shell", name="body", verts=30)
    # 卡箍快装端口（左右两端，小型卡箍/法兰）
    for s in (-1, 1):
        p = (c[0] + s * 0.21, c[1], c[2])   # 贴阀体端面（筒长 0.42 → ±0.21）
        k.flange(0.17, p, axis=(1, 0, 0), thick=0.04, mat="steel",
                 name=f"clamp{s}", n_bolts=4)
    # 阀杆：从阀体内部穿出，顶到执行头颈部（先建杆，后建头，保证相交）
    k.cyl(0.025, 0.30, (c[0], c[1], c[2] + 0.20 + 0.10), axis=(0, 0, 1),
          mat="steel", name="stem", verts=10)
    # 顶部不锈钢气动执行头（颈部埋进阀体外壁 0.02）
    lib.actuator(k, (c[0], c[1], c[2] + 0.20 - 0.02), r=0.13, h=0.28, name="act")
    return k


def spring_pressure_reducing_valve():
    """弹簧式减压阀：阀体 + 上方弹簧座 + 调节手轮。"""
    k = Kit("弹簧式减压阀")
    c = (0.0, 0.0, 0.42)
    lib.valve_body(k, c, axis=(1, 0, 0), r=0.24, L=0.50, name="vbody")
    # 阀盖 + 弹簧（上方一组扁圆环模拟弹簧）
    # 阀体外壁顶 = c[2] + r；阀盖底面要埋进去 40mm，不能悬在 0.30 上面
    z_bn, h_bn = c[2] + 0.24 - 0.04, 0.34
    lib.valve_bonnet(k, (c[0], c[1], z_bn), h=h_bn, r=0.13,
                     name="bonnet", stem_r=0.028)
    # 弹簧：套在阀杆外，底部贴阀盖顶面（不是凭空飘在中间）
    z_spr0 = z_bn + h_bn - 0.04
    for i in range(5):
        k.torus(0.145, 0.018, (c[0], c[1], z_spr0 + i * 0.045),
                axis=(0, 0, 1), mat="dark", name=f"spring{i}", major=18, minor=6)
    # 调节手轮：压在弹簧顶面
    lib.handwheel(k, (c[0], c[1], z_spr0 + 5 * 0.045 + 0.02), R=0.18,
                  axis=(0, 0, 1), name="wheel")
    return k


def globe_valve_symbol():
    """截止阀（globe valve）：阀体 + 内部阀座 + 阀杆 + 手轮 + 两端法兰。

    原名带「符号」，因为当初只做了线稿符号的实体化。既然要出入场景的 GLB，
    这里直接做成真实的截止阀：球形阀体中段有隔板/阀座，阀杆沿 Z 穿出阀盖，
    顶端手轮；两端带螺栓法兰。符号形态由 SVG 投影继续保留。
    """
    k = Kit("截止阀")
    c = (0.0, 0.0, 0.42)
    r_body, L_body = 0.24, 0.52

    # ---- 阀体：中段球壳 + 两端短筒（用 revolve 做真阀体轮廓）----
    prof = [(r_body * 0.62, -L_body / 2)]
    prof += [(r_body * 0.86, -L_body * 0.34), (r_body, -L_body * 0.16)]
    prof += [(r_body, L_body * 0.16), (r_body * 0.86, L_body * 0.34),
             (r_body * 0.62, L_body / 2)]
    k.revolve(prof, c=c, axis=(1, 0, 0), mat="body", name="vbody", segs=36)
    # 两端法兰（压在阀体端面上，配螺栓圈）
    for s_ in (-1, 1):
        k.flange(r_body * 1.55, (s_ * L_body / 2, 0, c[2]), axis=(s_, 0, 0),
                 thick=0.05, mat="steel", name=f"fl{s_:+}", n_bolts=8)

    # ---- 内部阀座隔板（从阀体底部升起，把流道分成两侧）----
    k.box((0.035, r_body * 1.5, r_body * 0.86), (0, 0, c[2] - r_body * 0.42),
          mat="steel", name="seat")
    k.cyl(r_body * 0.42, 0.030, (0, 0, c[2] - r_body * 0.06), axis=(0, 0, 1),
          mat="steel", name="seat_ring", verts=24)

    # ---- 阀盖 + 填料函 + 阀杆 + 手轮 ----
    bn_z = c[2] + r_body * 0.92          # 阀盖底面：埋进阀体外壁
    k.cyl(r_body * 0.60, 0.045, (0, 0, bn_z + 0.02), axis=(0, 0, 1),
          mat="steel", name="bn_fl", verts=24)
    k.cyl(r_body * 0.46, 0.20, (0, 0, bn_z + 0.14), axis=(0, 0, 1),
          mat="body", name="bonnet", verts=22)
    k.cyl(r_body * 0.52, 0.05, (0, 0, bn_z + 0.265), axis=(0, 0, 1),
          mat="steel", name="packing", verts=22)
    # 阀杆：从阀座一路顶到手轮（连续，不留缝）
    stem_top = bn_z + 0.52
    k.cyl(0.026, stem_top - (c[2] - r_body * 0.30),
          (0, 0, (stem_top + c[2] - r_body * 0.30) / 2), axis=(0, 0, 1),
          mat="steel", name="stem", verts=14)
    # 阀芯（cone，压在阀座上）
    k.cyl(0.085, 0.070, (0, 0, c[2] - r_body * 0.02), axis=(0, 0, 1),
          r2=0.050, mat="steel", name="disc", verts=20)
    # 手轮：轮毂 + 轮缘 + 辐条
    k.cyl(0.045, 0.055, (0, 0, stem_top + 0.02), axis=(0, 0, 1), mat="dark",
          name="wheel_hub", verts=18)
    k.torus(0.185, 0.020, (0, 0, stem_top + 0.02), axis=(0, 0, 1),
            mat="dark", name="wheel_rim", major=30, minor=8)
    for i in range(4):
        a = math.pi / 2 * i
        k.box((0.175, 0.026, 0.020),
              (0.088 * math.cos(a), 0.088 * math.sin(a), stem_top + 0.02),
              rot=(0, 0, a), mat="dark", name=f"spoke{i}")
    # 手轮顶端螺母（收口）
    k.cyl(0.036, 0.030, (0, 0, stem_top + 0.062), axis=(0, 0, 1),
          mat="steel", name="wheel_nut", verts=14)

    # ---- 阀体底部：支架/垫墩，把阀体托到地面（不留悬空）----
    z_bot = c[2] - r_body
    k.cyl(0.075, z_bot - 0.02, (0, 0, (z_bot + 0.02) / 2), axis=(0, 0, 1),
          mat="dark", name="pedestal", verts=18)
    k.box((0.30, 0.24, 0.045), (0, 0, 0.0225), mat="dark", name="ped_plate")
    return k


def manual_flanged_valve():
    """手动法兰阀：强调两端大法兰的手动阀（lib.gate_valve，手轮+阀盖）。"""
    k = Kit("手动法兰阀")
    lib.gate_valve(k, (0.0, 0.0, 0.45), axis=(1, 0, 0), r=0.28, L=0.68,
                   wheel=True, name="fv")
    return k


def manual_ball_valve_lever():
    """手动球阀-手柄：球体阀芯 + 手柄杠杆（lib.ball_valve）。"""
    k = Kit("手动球阀-手柄")
    lib.ball_valve(k, (0.0, 0.0, 0.45), axis=(1, 0, 0), r=0.24, L=0.56,
                   lever=True, name="bv")
    return k


def manual_gate_valve():
    """手动闸阀：阀体 + 阀盖 + 手轮 + 可见的升降阀杆（区别于法兰阀的亮点是升降杆）。"""
    k = Kit("手动闸阀")
    c = (0.0, 0.0, 0.45)
    lib.valve_body(k, c, axis=(1, 0, 0), r=0.25, L=0.56, name="vbody")
    z_bn = c[2] + 0.25 - 0.04     # 阀盖底面：埋进阀体外壁（体外径顶 = c[2]+0.25）
    h_bn = 0.36                   # 阀盖高 → 顶面 z_bn + h_bn
    lib.valve_bonnet(k, (c[0], c[1], z_bn), h=h_bn, r=0.13,
                     name="bonnet", stem_r=0.030)
    # 升降阀杆：从阀盖内一路伸到手轮（连续，不悬空）
    z_top = z_bn + h_bn           # 0.45 + 0.66 = 1.11
    k.cyl(0.030, h_bn + 0.16, (c[0], c[1], z_bn + (h_bn + 0.16) / 2),
          axis=(0, 0, 1), mat="steel", name="rising_stem", verts=12)
    lib.handwheel(k, (c[0], c[1], z_top + 0.10), R=0.18, axis=(0, 0, 1),
                  name="wheel")
    return k


def electric_butterfly_valve():
    """电动蝶阀：管段 + 斜置阀板 + 阀杆 + 电动执行头（lib.butterfly_valve）。（GLB）"""
    k = Kit("电动蝶阀")
    lib.butterfly_valve(k, (0.0, 0.0, 0.40), axis=(1, 0, 0), r=0.26, L=0.26,
                        name="btv")
    return k


def check_valve():
    """止回阀：旋转体阀体 + 两端法兰 + 顶部检修盖（lib.check_valve）。（GLB）"""
    k = Kit("止回阀")
    lib.check_valve(k, (0.0, 0.0, 0.40), axis=(1, 0, 0), r=0.26, L=0.50,
                    name="cv")
    return k


# ================================================================ PIPE (9)

def _run(k, p0, d, L, r, mat="body", name="run", flange=True, fl_r=None):
    """沿方向 d 从 p0 起做一段直管，末端可选法兰；返回末端点与方向。"""
    d = Vector(d).normalized()
    p0 = Vector(p0)
    p1 = p0 + d * L
    k.cyl(r, L, tuple((p0 + p1) / 2), axis=tuple(d), mat=mat, name=name)
    if flange:
        k.flange(fl_r or r * 1.28, tuple(p1), axis=tuple(d), thick=0.045,
                 mat="steel", name=name + "_fl", n_bolts=8)
    return tuple(p1), tuple(d)


def _bend(k, start, tangent, normal, bend_r, sweep, r, name="bend", n=16):
    """圆弧弯 + 两端法兰（法兰贴在弯头两端面上）。"""
    k.flange(r * 1.28, tuple(start), axis=tuple(Vector(tangent).normalized()),
             thick=0.045, mat="steel", name=name + "_fla", n_bolts=8)
    end, end_t = k.elbow(start, tangent, normal, bend_r, sweep, r, name=name, n=n)
    k.flange(r * 1.28, end, axis=end_t, thick=0.045, mat="steel",
             name=name + "_flb", n_bolts=8)
    return end, end_t


def pipe__elbow_45_swept():
    """45°圆弧弯头：光滑圆弧 + 两端短直管 + 法兰。"""
    k = Kit("45°圆弧弯头")
    r = 0.135
    p, _ = _run(k, (-0.86, 0, 0.30), (1, 0, 0), 0.30, r, name="inlet", flange=False)
    k.flange(r * 1.28, (-0.86, 0, 0.30), axis=(1, 0, 0), thick=0.045,
             mat="steel", name="fl_in", n_bolts=8)
    end, et = k.elbow(tuple(p), (1, 0, 0), (0, 0, 1), 0.62, 45, r, name="bend", n=14)
    k.flange(r * 1.28, end, axis=et, thick=0.045, mat="steel", name="fl_out",
             n_bolts=8)
    return k


def pipe__elbow_45_mitered():
    """45°弯头-斜接：两段直管成 45°，接口有环焊缝（无圆弧）。"""
    k = Kit("45°弯头-斜接")
    r = 0.135
    v = (0.10, 0.0, 0.34)
    k.cyl(r, 0.80, (-0.30, 0, 0.34), axis=(1, 0, 0), mat="body", name="inlet")
    d = (0.7071, 0, 0.7071)
    k.cyl(r, 0.80, (v[0] + 0.283, 0, v[2] + 0.283), axis=d, mat="body", name="outlet")
    k.torus(r, 0.042, v, axis=(0.7071, 0, -0.7071), mat="accent", name="weld",
            major=22, minor=8)
    k.flange(r * 1.28, (-0.70, 0, 0.34), axis=(1, 0, 0), thick=0.045,
             mat="steel", name="fl_in", n_bolts=8)
    k.flange(r * 1.28, (v[0] + 0.566, 0, v[2] + 0.566), axis=d, thick=0.045,
             mat="steel", name="fl_out", n_bolts=8)
    return k


def pipe__elbow_45_mitered_up():
    """45°弯头-斜接（上出）：进口水平，出口严格竖直向上。"""
    k = Kit("45°弯头-斜接（上出）")
    r = 0.135
    v = (0.10, 0.0, 0.34)
    k.cyl(r, 0.80, (-0.30, 0, 0.34), axis=(1, 0, 0), mat="body", name="inlet")
    k.cyl(r, 0.80, (v[0], 0, v[2] + 0.40), mat="body", name="outlet")
    k.torus(r, 0.042, v, axis=(0.7071, 0, 0.7071), mat="accent", name="weld",
            major=22, minor=8)
    k.flange(r * 1.28, (-0.70, 0, 0.34), axis=(1, 0, 0), thick=0.045,
             mat="steel", name="fl_in", n_bolts=8)
    k.flange(r * 1.28, (v[0], 0, v[2] + 0.80), axis=(0, 0, 1), thick=0.045,
             mat="steel", name="fl_out", n_bolts=8)
    return k


def pipe__elbow_45_mitered_reverse():
    """45°弯头-斜接（反向）：进口水平向右，出口向左上（与斜接镜向）。"""
    k = Kit("45°弯头-斜接（反向）")
    r = 0.135
    v = (-0.10, 0.0, 0.34)
    k.cyl(r, 0.80, (0.30, 0, 0.34), axis=(1, 0, 0), mat="body", name="inlet")
    d = (-0.7071, 0, 0.7071)
    k.cyl(r, 0.80, (v[0] - 0.283, 0, v[2] + 0.283), axis=d, mat="body", name="outlet")
    k.torus(r, 0.042, v, axis=(0.7071, 0, 0.7071), mat="accent", name="weld",
            major=22, minor=8)
    k.flange(r * 1.28, (0.70, 0, 0.34), axis=(1, 0, 0), thick=0.045,
             mat="steel", name="fl_in", n_bolts=8)
    k.flange(r * 1.28, (v[0] - 0.566, 0, v[2] + 0.566), axis=d, thick=0.045,
             mat="steel", name="fl_out", n_bolts=8)
    return k


def pipe__elbow_90_short_radius():
    """90°弯头-短半径：弯曲半径≈1D，转弯紧凑。"""
    k = Kit("90°弯头-短半径")
    r = 0.135
    p, _ = _run(k, (-0.72, 0, 0.26), (1, 0, 0), 0.30, r, name="inlet", flange=False)
    k.flange(r * 1.28, (-0.72, 0, 0.26), axis=(1, 0, 0), thick=0.045,
             mat="steel", name="fl_in", n_bolts=8)
    end, et = _bend(k, tuple(p), (1, 0, 0), (0, 0, 1), 0.30, 90, r, name="bend")
    _run(k, end, et, 0.22, r, name="outlet")
    return k


def pipe__elbow_90_long_radius():
    """90°弯头-长半径：弯曲半径≈1.5D，弧线舒展。"""
    k = Kit("90°弯头-长半径")
    r = 0.135
    p, _ = _run(k, (-0.95, 0, 0.26), (1, 0, 0), 0.36, r, name="inlet", flange=False)
    k.flange(r * 1.28, (-0.95, 0, 0.26), axis=(1, 0, 0), thick=0.045,
             mat="steel", name="fl_in", n_bolts=8)
    end, et = _bend(k, tuple(p), (1, 0, 0), (0, 0, 1), 0.62, 90, r, name="bend", n=18)
    _run(k, end, et, 0.30, r, name="outlet")
    return k


def pipe__elbow_90_square():
    """90°直角弯头：方角转弯（斜接），接口有环焊缝。"""
    k = Kit("90°直角弯头")
    r = 0.135
    v = (0.10, 0.0, 0.28)
    k.cyl(r, 0.80, (-0.30, 0, 0.28), axis=(1, 0, 0), mat="body", name="inlet")
    k.cyl(r, 0.80, (0.10, 0, 0.68), mat="body", name="outlet")
    k.torus(r, 0.042, v, axis=(0.7071, 0, 0.7071), mat="accent", name="weld",
            major=22, minor=8)
    k.flange(r * 1.28, (-0.70, 0, 0.28), axis=(1, 0, 0), thick=0.045,
             mat="steel", name="fl_in", n_bolts=8)
    k.flange(r * 1.28, (0.10, 0, 1.08), axis=(0, 0, 1), thick=0.045,
             mat="steel", name="fl_out", n_bolts=8)
    return k


def pipe__bend_90_long_radius():
    """90°长半径弯管：长直管段 + 大半径平滑弯曲（弯管而非弯头）。"""
    k = Kit("90°长半径弯管")
    r = 0.135
    p, _ = _run(k, (-1.30, 0, 0.30), (1, 0, 0), 0.72, r, name="inlet", flange=False)
    k.flange(r * 1.28, (-1.30, 0, 0.30), axis=(1, 0, 0), thick=0.045,
             mat="steel", name="fl_in", n_bolts=8)
    end, et = _bend(k, tuple(p), (1, 0, 0), (0, 0, 1), 0.56, 90, r, name="bend", n=20)
    _run(k, end, et, 0.62, r, name="outlet")
    return k


def pipe__return_bend_u():
    """U型回弯管：180° 回弯，进出口两段平行朝上。"""
    k = Kit("U型回弯管")
    r = 0.135
    # 左右两段竖直管：下端要伸进 180° 弯的入口环（弯心半径 0.32、管半径 r）
    # 腿长必须让底端 <= 弯中心高度，否则腿和弯头之间有一整段空气
    k.cyl(r, 0.74, (-0.32, 0, 0.30 + 0.37), mat="body", name="leg_a")
    k.cyl(r, 0.74, (0.32, 0, 0.30 + 0.37), mat="body", name="leg_b")
    # normal 指向圆心：圆心 = start + bend_r*normal，要落在 (0,0,0.30) 才能
    # 从 -0.32 绕过底部回到 +0.32；写 (-1,0,0) 会往 -0.96 弯出去（两条腿各奔东西）
    k.elbow((-0.32, 0, 0.30), (0, 0, -1), (1, 0, 0), 0.32, 180, r,
            name="ubend", n=24)
    for tag, x in (("a", -0.32), ("b", 0.32)):
        k.flange(r * 1.28, (x, 0, 1.04), axis=(0, 0, 1), thick=0.045,
                 mat="steel", name=f"fl_{tag}", n_bolts=8)
    return k


def pipe__three_branch_fitting():
    """三支管接头：Y 形分叉，主管水平 + 两支管斜出 + 中部球节。"""
    k = Kit("三支管接头")
    j = (0.0, 0.0, 0.34)
    k.cyl(0.155, 0.90, (-0.46, 0, 0.34), axis=(1, 0, 0), mat="body", name="main")
    for tag, sgn in (("up", 1), ("dn", -1)):
        d = Vector((0.72, 0, 0.70 * sgn)).normalized()
        _run(k, j, tuple(d), 0.78, 0.115, name=f"br_{tag}", fl_r=0.148)
    k.sphere(0.170, j, mat="body", name="junction", segs=20, rings=12)
    k.flange(0.192, (-0.91, 0, 0.34), axis=(1, 0, 0), thick=0.045,
             mat="steel", name="fl_main", n_bolts=8)
    return k


MODELS = [
    # ---- pump (11) ----
    {"id": "pump__smooth-pump-casing", "name": "光面泵壳",
     "glb": None, "svg": "svg/pump/光面泵壳.svg", "build": "smooth_pump_casing"},
    {"id": "pump__acid-dosing-centrifugal-pump", "name": "加酸搅拌离心泵",
     "glb": None, "svg": "svg/pump/加酸搅拌离心泵.svg", "build": "acid_dosing_centrifugal_pump"},
    {"id": "pump__chemical-process-pump", "name": "化工流程泵",
     "glb": None, "svg": "svg/pump/化工流程泵.svg", "build": "chemical_process_pump"},
    {"id": "pump__single-stage-end-suction-pump", "name": "单级单吸离心泵",
     "glb": None, "svg": "svg/pump/单级单吸离心泵.svg", "build": "single_stage_end_suction_pump"},
    {"id": "pump__horizontal-multistage-pump", "name": "卧式多级离心泵",
     "glb": None, "svg": "svg/pump/卧式多级离心泵.svg", "build": "horizontal_multistage_pump"},
    {"id": "pump__horizontal-canned-motor-pump", "name": "卧式屏蔽泵",
     "glb": None, "svg": "svg/pump/卧式屏蔽泵.svg", "build": "horizontal_canned_motor_pump"},
    {"id": "pump__horizontal-vortex-pump", "name": "卧式漩涡泵",
     "glb": None, "svg": "svg/pump/卧式漩涡泵.svg", "build": "horizontal_vortex_pump"},
    {"id": "pump__horizontal-pump-body", "name": "卧式泵体",
     "glb": None, "svg": "svg/pump/卧式泵体.svg", "build": "horizontal_pump_body"},
    {"id": "pump__horizontal-magnetic-drive-pump", "name": "卧式磁力驱动泵",
     "glb": None, "svg": "svg/pump/卧式磁力驱动泵.svg", "build": "horizontal_magnetic_drive_pump"},
    {"id": "pump__vertical-multistage-pump", "name": "立式多级离心泵",
     "glb": "pump/vertical-multistage-pump.glb",
     "svg": "svg/pump/vertical-multistage-pump.svg", "build": "vertical_multistage_pump"},
    {"id": "pump__submersible-sewage-pump", "name": "潜水排污泵",
     "glb": "pump/submersible-sewage-pump.glb",
     "svg": "svg/pump/submersible-sewage-pump.svg", "build": "submersible_sewage_pump"},
    # ---- valve (11) ----
    {"id": "valve__three-way-plug-valve", "name": "三通旋塞阀门",
     "glb": None, "svg": "svg/valve/三通旋塞阀门.svg", "build": "three_way_plug_valve"},
    {"id": "valve__three-way-valve", "name": "三通阀门",
     "glb": None, "svg": "svg/valve/三通阀门.svg", "build": "three_way_valve"},
    {"id": "valve__minimum-flow-valve", "name": "最小流量阀",
     "glb": None, "svg": "svg/valve/最小流量阀.svg", "build": "minimum_flow_valve"},
    {"id": "valve__sanitary-pneumatic-control-valve", "name": "卫生级气动调节阀",
     "glb": None, "svg": "svg/valve/卫生级气动调节阀.svg", "build": "sanitary_pneumatic_control_valve"},
    {"id": "valve__spring-pressure-reducing-valve", "name": "弹簧式减压阀",
     "glb": None, "svg": "svg/valve/弹簧式减压阀.svg", "build": "spring_pressure_reducing_valve"},
    {"id": "valve__globe-valve-symbol", "name": "截止阀-符号",
     "glb": None, "svg": "svg/valve/截止阀-符号.svg", "build": "globe_valve_symbol"},
    {"id": "valve__manual-flanged-valve", "name": "手动法兰阀",
     "glb": None, "svg": "svg/valve/手动法兰阀.svg", "build": "manual_flanged_valve"},
    {"id": "valve__manual-ball-valve-lever", "name": "手动球阀-手柄",
     "glb": None, "svg": "svg/valve/手动球阀-手柄.svg", "build": "manual_ball_valve_lever"},
    {"id": "valve__manual-gate-valve", "name": "手动闸阀",
     "glb": None, "svg": "svg/valve/手动闸阀.svg", "build": "manual_gate_valve"},
    {"id": "valve__electric-butterfly-valve", "name": "电动蝶阀",
     "glb": "valve/electric-butterfly-valve.glb",
     "svg": "svg/valve/electric-butterfly-valve.svg", "build": "electric_butterfly_valve"},
    {"id": "valve__check-valve", "name": "止回阀",
     "glb": "valve/check-valve.glb",
     "svg": "svg/valve/check-valve.svg", "build": "check_valve"},
    # ---- pipe (9) ----
    {"id": "pipe__elbow-45-swept", "name": "45°圆弧弯头",
     "glb": None, "svg": "svg/pipe/45°圆弧弯头.svg", "build": "pipe__elbow_45_swept"},
    {"id": "pipe__elbow-45-mitered", "name": "45°弯头-斜接",
     "glb": None, "svg": "svg/pipe/45°弯头-斜接.svg", "build": "pipe__elbow_45_mitered"},
    {"id": "pipe__elbow-45-mitered-up", "name": "45°弯头-斜接（上出）",
     "glb": None, "svg": "svg/pipe/45°弯头-斜接（上出）.svg",
     "build": "pipe__elbow_45_mitered_up"},
    {"id": "pipe__elbow-45-mitered-reverse", "name": "45°弯头-斜接（反向）",
     "glb": None, "svg": "svg/pipe/45°弯头-斜接（反向）.svg",
     "build": "pipe__elbow_45_mitered_reverse"},
    {"id": "pipe__elbow-90-short-radius", "name": "90°弯头·短半径",
     "glb": None, "svg": "svg/pipe/90°弯头-短半径.svg", "build": "pipe__elbow_90_short_radius"},
    {"id": "pipe__elbow-90-long-radius", "name": "90°弯头-长半径",
     "glb": None, "svg": "svg/pipe/90°弯头-长半径.svg", "build": "pipe__elbow_90_long_radius"},
    {"id": "pipe__elbow-90-square", "name": "90°直角弯头",
     "glb": None, "svg": "svg/pipe/90°直角弯头.svg", "build": "pipe__elbow_90_square"},
    {"id": "pipe__bend-90-long-radius", "name": "90°长半径弯管",
     "glb": None, "svg": "svg/pipe/90°长半径弯管.svg", "build": "pipe__bend_90_long_radius"},
    {"id": "pipe__return-bend-u", "name": "U型回弯管",
     "glb": None, "svg": "svg/pipe/U型回弯管.svg", "build": "pipe__return_bend_u"},
    {"id": "pipe__three-branch-fitting", "name": "三支管接头",
     "glb": None, "svg": "svg/pipe/三支管接头.svg", "build": "pipe__three_branch_fitting"},
]
