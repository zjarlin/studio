"""scada-resource inst_b：19 个装置/输送类模型（一键 GLB + 同源 SVG）。

分批写入，每批 5~7 个模型，跑 OK 再追加下一批。只依赖 kit.py / lib.py 现成图元。
"""
import math

from kit import Kit
import lib

TAU = 2 * math.pi


# ================= batch 1：device__ 七台装置 =================

def nitrogen_generator():
    """制氮机：两个立式吸附塔 + 顶部连通管 + 空气缓冲罐（全部落地/连通）。

    修复：旧版两塔用 tank_vertical 的 legs_h=0.22 默认值，塔体伸到 z<0（穿地），
    缓冲罐放在 y=-1.15 处与塔之间空 0.4m，整只罐是孤立的。
    现在塔腿落地、缓冲罐用短管接到塔身下部。
    """
    k = Kit("制氮机")
    tower_r, tower_h, legs_h = 0.30, 1.50, 0.22
    for s_ in (-1, 1):
        lib.tank_vertical(k, (s_ * 0.60, 0, legs_h + 0.02), r=tower_r, h=tower_h,
                          mat="shell", name=f"tower{s_}", top="ellipse",
                          bottom="ellipse", legs_h=legs_h)
        k.cyl(0.05, 0.22, (s_ * 0.60, 0, legs_h + tower_h + tower_r * 0.5 + 0.05),
              axis=(0, 0, 1), mat="body", name=f"tower{s_}_noz", verts=20)
    # 顶部连通管：两端插进两塔的顶接管
    k.pipe([(-0.60, 0, legs_h + tower_h + tower_r * 0.5 + 0.24),
            (0.60, 0, legs_h + tower_h + tower_r * 0.5 + 0.24)], 0.035,
           mat="body", name="top_pipe")
    # 空气缓冲罐：移到塔侧，靠短管相连（不再是一个孤岛）
    buf_c = (0.0, -0.98, legs_h + 0.02 + 0.34)
    lib.tank_horizontal(k, buf_c, r=0.34, L=1.05, axis=(1, 0, 0), name="buffer",
                        saddles=True, manhole=True)
    # 塔身外壁（y=-0.30）→ 缓冲罐筒壁（y=-0.98+0.34=-0.64）的短接
    k.pipe([(-0.60, -0.24, buf_c[2]), (-0.60, -0.70, buf_c[2])], 0.055,
           mat="body", name="buf_line")
    return k


def horizontal_yeast_dryer():
    """卧式酵母干燥器：长卧式转筒 + 驱动电机 + 进出料口。"""
    k = Kit("卧式酵母干燥器")
    lib.tank_horizontal(k, (0, 0, 0.55), r=0.45, L=1.9, axis=(1, 0, 0),
                        name="drum", saddles=True, manhole=True)
    lib.motor(k, (-1.30, 0, 0.55), axis=(1, 0, 0), r=0.17, L=0.42,
              fins=6, name="drive")
    k.cyl(0.16, 0.28, (-1.02, 0, 0.55), axis=(1, 0, 0), mat="body",
          name="inlet")
    k.cyl(0.16, 0.28, (1.02, 0, 0.55), axis=(1, 0, 0), mat="body",
          name="outlet")
    lib.saddle(k, 0.45, 1.1, 0, 0.10, mat="dark", name="saddle")
    return k


def deburring_machine():
    """去毛刺机：机架台面 + 立柱 + 主轴头 + 磨轮 + 集尘罩。

    修复：旧版台面在 x∈[-0.83, 0.14] 而主轴/磨轮在 x≈0.62~0.90 —— 整个磨头组
    飘在台面右外侧 0.5m 的空中。现在磨头用立柱固定在台面上，全部落在台面轮廓内。
    """
    k = Kit("去毛刺机")
    sx, sy, sz = 0.90, 0.60, 0.85
    lib.machine_frame(k, (0, 0, 0), sx, sy, sz, name="bench")
    tbl_z = sz + 0.055                      # 工作台面高
    # 立柱：根部埋进台面，顶端托住主轴箱
    col_x, col_h = 0.30, 0.40
    k.cyl(0.055, col_h, (col_x, 0, tbl_z - 0.04 + col_h / 2), axis=(0, 0, 1),
          mat="dark", name="column", verts=20)
    # 主轴箱：挂在立柱上（x 方向跨过立柱）
    head_z = tbl_z - 0.04 + col_h
    k.box((0.26, 0.18, 0.14), (col_x, 0, head_z + 0.05), mat="dark",
          name="head")
    # 主轴（水平，朝 -x 伸出）+ 磨轮
    k.cyl(0.05, 0.20, (col_x - 0.20, 0, head_z + 0.05), axis=(1, 0, 0),
          mat="steel", name="spindle", verts=20)
    k.torus(0.15, 0.04, (col_x - 0.32, 0, head_z + 0.05), axis=(1, 0, 0),
            mat="dark", name="wheel", major=28, minor=10)
    k.cyl(0.035, 0.12, (col_x - 0.32, 0, head_z + 0.05), axis=(1, 0, 0),
          mat="steel", name="wheel_shaft", verts=14)
    # 集尘罩：罩在磨轮上方，底部坐在主轴箱顶面
    k.cyl(0.20, 0.34, (col_x - 0.28, 0, head_z + 0.12 + 0.15), r2=0.06,
          axis=(0, 0, 1), mat="shell", name="hood", verts=26)
    return k


def coordinate_measuring_machine():
    """坐标测量机：大理石平台 + 两根立柱 + 龙门横梁 + 竖直测头。

    修复：旧版横梁两端 z=1.20 而立柱顶端在 1.65 —— 横梁横穿立柱中段、两端悬空；
    测头在 z 0.46~0.95，与横梁之间空 0.9m。现在横梁坐在柱顶，测头从横梁垂下。
    """
    k = Kit("坐标测量机")
    tbl_x, tbl_y, tbl_t = 1.40, 1.00, 0.15
    k.box((tbl_x, tbl_y, tbl_t), (0, 0, tbl_t / 2), mat="dark", name="table")
    col_r, col_h = 0.05, 1.10
    col_y = tbl_y / 2 - col_r - 0.02
    for s_ in (-1, 1):
        k.cyl(col_r, col_h, (0, s_ * col_y, tbl_t - 0.02 + col_h / 2),
              axis=(0, 0, 1), mat="dark", name=f"col{s_}", verts=20)
    beam_z = tbl_t - 0.02 + col_h          # 柱顶
    beam_h = 0.09
    # 立柱在 y=±col_y，横梁必须沿 Y 跨过两根柱顶（旧版沿 X，两端都悬空）
    k.box((0.10, 2 * col_y + 2 * col_r, beam_h),
          (0, 0, beam_z + beam_h / 2 - 0.02), mat="dark", name="beam")
    # 滑架 + 测头：从横梁底面往下挂
    car_z = beam_z - 0.02
    k.box((0.15, 0.22, 0.12), (0, 0, car_z - 0.06), mat="steel", name="carriage")
    probe_z0 = car_z - 0.12
    probe_len = 0.60
    k.cyl(0.026, probe_len, (0, 0, probe_z0 - probe_len / 2), axis=(0, 0, 1),
          mat="steel", name="probe", verts=16)
    k.sphere(0.032, (0, 0, probe_z0 - probe_len), mat="accent", name="tip",
             segs=20, rings=12)
    # —— 细节：让零件数与三角面都达到 GLB 门槛 ——
    # 台面下的四点气浮垫（机床落地支撑）
    for dx in (-1, 1):
        for dy in (-1, 1):
            k.cyl(0.075, 0.09, (dx * (tbl_x / 2 - 0.18), dy * (tbl_y / 2 - 0.18),
                                -0.045), axis=(0, 0, 1), mat="dark",
                  name=f"pad{dx}{dy}", verts=18)
    # 台面上的工件夹具（量块）
    k.box((0.26, 0.18, 0.10), (-0.42, 0, tbl_t + 0.05), mat="steel", name="vblock")
    k.box((0.10, 0.10, 0.16), (-0.42, 0, tbl_t + 0.15), mat="accent", name="gauge")
    # 横梁上的导轨护罩（两根柱之间）
    k.box((0.16, 2 * col_y - 0.02, 0.05), (0, 0, beam_z - 0.045), mat="shell",
          name="rail_cover")
    # 立柱底部的法兰盘
    for s_ in (-1, 1):
        k.cyl(col_r * 2.1, 0.05, (0, s_ * col_y, tbl_t + 0.005), axis=(0, 0, 1),
              mat="dark", name=f"col{s_}_fl", verts=22)
    return k


def multi_axis_lathe():
    """多轴车床：床身 + 主轴箱 + 刀塔 + 尾座（有导轨）。"""
    k = Kit("多轴车床")
    lib.machine_frame(k, (0, 0, 0), 1.6, 0.7, 0.55, name="bed")
    for s in (-1, 1):
        lib.beam(k, (-0.72, s * 0.26, 0.52), (0.72, s * 0.26, 0.52),
                 0.025, 0.025, mat="steel", name=f"rail{s}")
    k.box((0.42, 0.45, 0.42), (-0.85, 0, 0.73), mat="body", name="headstock")
    k.cyl(0.14, 0.20, (-0.85, 0, 1.05), axis=(1, 0, 0), mat="steel",
          name="spindle")
    # 刀塔：底面坐在工作台面（0.55 + 0.055 = 0.605）上
    tbl_z = 0.605
    tur_h = 0.24
    k.cyl(0.17, tur_h, (0.28, 0, tbl_z + tur_h / 2 - 0.02), axis=(0, 0, 1),
          mat="dark", name="turret", verts=24)
    # 刀塔上的 6 把刀：装在刀塔顶盘外缘
    for i in range(6):
        a = TAU * i / 6
        k.cyl(0.03, 0.16, (0.28 + 0.21 * math.cos(a), 0.21 * math.sin(a),
                           tbl_z + tur_h - 0.09), axis=(0, 0, 1), mat="steel",
              name=f"tool{i}", verts=10)
    k.box((0.35, 0.38, 0.40), (0.88, 0, 0.72), mat="body", name="tailstock")
    k.cyl(0.06, 0.30, (0.88, 0, 0.98), axis=(1, 0, 0), mat="steel",
          name="quill")
    return k


def soybean_processing_system():
    """大豆处理系统：浸泡罐 + 输送螺旋 + 平台架子（组合体）。"""
    k = Kit("大豆处理系统")
    lib.tank_vertical(k, (-0.80, 0, 0.20), r=0.32, h=1.1, mat="shell",
                      name="soak", top="ellipse", bottom="ellipse")
    lib.screw_conveyor(k, (0, 0, 0.50), L=1.25, r=0.15, h=0.60, name="screw")
    lib.machine_frame(k, (0.92, 0, 0), 0.9, 0.6, 1.05, name="platform")
    k.box((0.92, 0.06, 0.05), (0.92, 0, 1.08), mat="steel", name="floor")
    k.pipe([(0.60, 0, 1.10), (0.82, 0, 1.07)], 0.05, mat="body",
           name="feed_pipe")
    return k


def stirring_emulsifier():
    """搅拌乳化机：立式罐 + 顶置搅拌 + 底部均质头。"""
    k = Kit("搅拌乳化机")
    lib.tank_vertical(k, (0, 0, 0.22), r=0.40, h=1.2, mat="shell",
                      name="tank", top="ellipse", bottom="cone")
    lib.agitator(k, (0, 0, 1.66), 1.66, r=0.09, h=0.9, blades=3, name="agit")
    k.cyl(0.17, 0.30, (0, 0, 0.07), axis=(0, 0, 1), mat="body",
          name="homogenizer")
    k.pipe([(0, 0, 0.04), (0, 0, -0.16)], 0.06, mat="body",
           name="hom_out")
    return k


def cnc_coordinate_measuring_machine():
    """数控坐标测量机：CMM 龙门 + 控制柜 + 电机罩（全部落地/贴合）。

    修复：旧版横梁 z=1.32 悬在柱顶 1.25~1.83 之间、电机罩与控制柜都在机外空中。
    现在横梁坐柱顶，电机罩坐在横梁上，控制柜落地并靠在平台侧边。
    """
    k = Kit("数控坐标测量机")
    tbl_x, tbl_y, tbl_t = 1.50, 1.10, 0.18
    k.box((tbl_x, tbl_y, tbl_t), (0, 0, tbl_t / 2), mat="dark", name="table")
    col_r, col_h = 0.05, 1.15
    col_y = tbl_y / 2 - col_r - 0.02
    for s_ in (-1, 1):
        k.cyl(col_r, col_h, (0, s_ * col_y, tbl_t - 0.02 + col_h / 2),
              axis=(0, 0, 1), mat="dark", name=f"col{s_}", verts=20)
    beam_z = tbl_t - 0.02 + col_h
    beam_h = 0.10
    # 同上：横梁沿 Y 跨柱顶
    k.box((0.10, 2 * col_y + 2 * col_r, beam_h),
          (0, 0, beam_z + beam_h / 2 - 0.02), mat="dark", name="beam")
    car_z = beam_z - 0.02
    k.box((0.18, 0.24, 0.14), (0, 0, car_z - 0.07), mat="steel", name="carriage")
    probe_len = 0.70
    k.cyl(0.026, probe_len, (0, 0, car_z - 0.14 - probe_len / 2), axis=(0, 0, 1),
          mat="steel", name="probe", verts=16)
    k.sphere(0.034, (0, 0, car_z - 0.14 - probe_len), mat="accent", name="tip",
             segs=20, rings=12)
    # 电机罩：坐在横梁顶面（横梁顶 = beam_z + beam_h - 0.02）
    mc_z = beam_z + beam_h - 0.02
    k.box((0.26, 0.30, 0.28), (0, 0.34, mc_z + 0.14), mat="shell", name="mcover")
    # 控制柜：落地，左侧面贴住平台右端
    cab_w = 0.52
    lib.cabinet(k, (tbl_x / 2 + cab_w / 2 - 0.02, 0.0, 0.0), w=cab_w, d=0.42,
                h=1.05, name="ccab")
    return k


def agv_carrier():
    """AGV 搬运车：扁平底盘 + 四轮 + 顶部滚筒台面 + 激光雷达柱。"""
    k = Kit("AGV-搬运车")
    # 车体：底面留 0.02 离地（轮子撑起），顶面 z_top = 0.14
    z_top = 0.14
    k.box((1.0, 0.7, z_top), (0, 0, z_top / 2), mat="dark", name="chassis")
    for i, (dx, dy) in enumerate(((-0.42, -0.30), (-0.42, 0.30),
                                  (0.42, -0.30), (0.42, 0.30))):
        k.cyl(0.125, 0.10, (dx, dy, 0.06), axis=(1, 0, 0), mat="steel",
              name=f"wheel{i}", verts=24)
        k.cyl(0.085, 0.04, (dx, dy, 0.06), axis=(1, 0, 0), mat="dark",
              name=f"wheel{i}_b", verts=20)
    # 滚筒台面：压在车体顶面上（旧版 0.215 悬空 0.05）
    t_th = 0.05
    k.box((0.92, 0.62, t_th), (0, 0, z_top + t_th / 2), mat="steel",
          name="roller_table")
    # 托辊：横跨车宽（轴沿 Y），沿 X 方向排 5 根，坐在台面上
    rol_r, rol_len = 0.030, 0.56
    for i in range(5):
        k.cyl(rol_r, rol_len, (-0.40 + i * 0.20, 0, z_top + t_th + rol_r),
              axis=(0, 1, 0), mat="steel", name=f"rol{i}", verts=18)
        for s_ in (-1, 1):
            k.box((0.05, 0.04, 0.05),
                  (-0.40 + i * 0.20, s_ * rol_len / 2, z_top + t_th + rol_r),
                  mat="dark", name=f"rol{i}_brg{s_}")
    # 激光雷达柱 + 雷达头：柱底埋进台面，柱顶接雷达
    pole_h = 0.34
    pole_z0 = z_top + t_th - 0.02
    k.cyl(0.05, pole_h, (0, 0, pole_z0 + pole_h / 2), axis=(0, 0, 1),
          mat="dark", name="lidar_pole", verts=16)
    k.cyl(0.09, 0.06, (0, 0, pole_z0 + pole_h + 0.03), axis=(0, 0, 1),
          mat="accent", name="lidar", verts=24)
    return k


def belt_scale():
    """皮带秤：lib.belt_conveyor + 称重托辊组 + 传感器盒。"""
    k = Kit("皮带秤")
    lib.belt_conveyor(k, (0, 0, 0), L=1.6, W=0.45, h=0.68, name="bs", legs=4)
    k.cyl(0.05, 0.42, (0, 0, 0.59), axis=(0, 1, 0), mat="steel",
          name="weigh_rol")
    k.box((0.05, 0.46, 0.14), (0, 0, 0.52), mat="dark", name="weigh_frame")
    for s in (-1, 1):
        k.cyl(0.02, 0.12, (0, s * 0.24, 0.46), axis=(0, 1, 0), mat="accent",
              name=f"loadcell{s}_b")
    k.box((0.14, 0.10, 0.14), (-0.72, 0.32, 0.78), mat="dark",
          name="sensor_box")
    k.pipe([(-0.72, 0.32, 0.78), (-0.72, 0.32, 0.94)], 0.018, mat="body",
           name="sensor_conduit")
    return k


def bucket_elevator_unit():
    """斗式提升机：机壳 + 顶部滚筒 + 料斗串 + 底座 + 张紧装置 + 出料溜槽。"""
    k = Kit("斗式提升机")
    h, w, d = 1.70, 0.42, 0.30
    lib.bucket_elevator(k, (0, 0, 0), h=h, w=w, d=d, name="be")
    # 颈部出料溜槽（机壳上部侧面伸出）
    k.box((0.30, d * 0.72, 0.15), (w * 0.5 + 0.12, 0, h * 0.90), mat="shell",
          name="chute")
    # 底部张紧装置：两侧调节螺杆 + 压板
    for s_ in (-1, 1):
        k.cyl(0.022, 0.24, (0, s_ * d * 0.62, 0.13), axis=(0, 0, 1),
              mat="steel", name=f"tension{s_}", verts=10)
        k.box((0.11, 0.05, 0.06), (0, s_ * d * 0.62, 0.27), mat="dark",
              name=f"tension_nut{s_}")
    # 检修门（前面板）
    k.box((w * 0.5, 0.02, h * 0.24), (0, -d / 2 - 0.012, h * 0.28),
          mat="accent", name="door")
    # 驱动装置：机头顶部的电机 + 减速箱
    lib.motor(k, (w * 0.5 + 0.26, 0, h + 0.06), axis=(1, 0, 0), r=0.10,
              L=0.22, fins=4, name="drive")
    k.box((0.16, 0.18, 0.20), (w * 0.5 + 0.08, 0, h + 0.02), mat="dark",
          name="gearbox")
    return k


def cross_belt_sorter():
    """交叉带分拣机：环形主线 + 若干斜置小车 + 支腿。"""
    k = Kit("交叉带分拣机")
    n = 12
    for i in range(n):
        a0 = TAU * i / n
        a1 = TAU * (i + 1) / n
        lib.beam(k, (0.85 * math.cos(a0), 0.5 * math.sin(a0), 0.62),
                 (0.85 * math.cos(a1), 0.5 * math.sin(a1), 0.62),
                 0.03, mat="body", name=f"seg{i}")
    for a in (0, TAU / 4, TAU / 2, TAU * 3 / 4):
        k.cyl(0.03, 0.60, (0.85 * math.cos(a), 0.5 * math.sin(a), 0.30),
              axis=(0, 0, 1), mat="dark", name=f"leg_{a:.2f}")
    for i, a in enumerate((0.35, 2.55, 4.75)):
        x, y = 0.85 * math.cos(a), 0.5 * math.sin(a)
        # 小车车体：底面压在环线带面上（带面 z = 0.62 + 0.03）
        car_h = 0.08
        k.box((0.20, 0.13, car_h), (x, y, 0.62 + 0.03 + car_h / 2 - 0.01),
              rot=(0, 0, a), mat="shell", name=f"car{i}")
        # 交叉带滑板：直接坐在车体顶面，随小车同向偏转（不再偏出去 0.14）
        k.box((0.17, 0.10, 0.04),
              (x, y, 0.62 + 0.03 + car_h + 0.01),
              rot=(0, 0, a), mat="accent", name=f"car{i}_sl")
    return k


def palletizing_robot():
    """码垛机器人：lib.robot_arm + 底座围栏 + 托盘垛。"""
    k = Kit("码垛机器人")
    lib.robot_arm(k, (0, 0, 0), name="arm", h=0.9, reach=0.7)
    # 围栏：柱子要落到地面，且扶手顶端连通两条边（旧版横杆端点悬空）
    lib.guard_rail(k, (0, 0, 0), 1.10, 1.10, h=0.52, name="fence", n=4)
    # 托盘垛：直接码在围栏内的地面上，逐层叠加（每层都压住下一层）
    px, py, lay_h = 0.95, 0.62, 0.135
    z = 0.0
    for i in range(4):
        lib.pallet(k, (px, py, z), w=0.5, d=0.4, h=0.10, name=f"pal{i}")
        # 货物压在托盘顶面（不是悬在托盘上方）
        k.box((0.44, 0.34, lay_h - 0.10), (px, py, z + 0.10 + (lay_h - 0.10) / 2),
              mat="dark", name=f"pal{i}_load")
        z += lay_h
    return k


def pneumatic_conveying_unit():
    """气力输送装置：风机 + 旋风分离器（锥底圆筒）+ 管道回路。"""
    k = Kit("气力输送装置")
    lib.fan_centrifugal(k, (-1.05, 0, 0.42), r=0.42, th=0.34, name="fan")
    # 旋风分离器：筒体下端 = 锥斗上端（都在 z=0.42），整体落在锥尖
    body_r, body_h = 0.34, 0.62
    body_z0 = 0.42
    k.cyl(body_r, body_h, (1.15, 0, body_z0 + body_h / 2), axis=(0, 0, 1),
          mat="shell", name="cyclone_body", verts=34)
    # 锥斗：从筒体下端收到底部排料口（剖面 dz 取负方向，避免朝上翻）
    k.revolve([(body_r, 0.0), (0.0, -0.40)], c=(1.15, 0, body_z0),
              axis=(0, 0, 1), mat="shell", name="cyclone_cone", segs=32)
    # 排料口：接在锥尖上（锥尖 z = body_z0 - 0.40）
    k.cyl(0.10, 0.22, (1.15, 0, body_z0 - 0.40 - 0.09), axis=(0, 0, 1),
          mat="body", name="cyclone_out", verts=20)
    # 管道：从风机出口（蜗壳顶）绕到旋风分离器顶部切向入口
    k.pipe([(-1.05, 0, 0.42 + 0.42), (-1.05, 0, 1.42), (1.15, 0, 1.42),
            (1.15, 0, body_z0 + body_h - 0.02)], 0.05, mat="body",
           name="line")
    return k



MODELS = [
    {"id": "device__nitrogen-generator", "name": "制氮机",
     "glb": "glb/device/nitrogen-generator.glb", "svg": "svg/device/制氮机.svg", "build": "nitrogen_generator"},
    {"id": "device__horizontal-yeast-dryer", "name": "卧式酵母干燥器",
     "glb": "glb/device/horizontal-yeast-dryer.glb", "svg": "svg/device/卧式酵母干燥器.svg", "build": "horizontal_yeast_dryer"},
    {"id": "device__deburring-machine", "name": "去毛刺机",
     "glb": "glb/device/deburring-machine.glb", "svg": "svg/device/去毛刺机.svg", "build": "deburring_machine"},
    {"id": "device__coordinate-measuring-machine", "name": "坐标测量机",
     "glb": "glb/device/coordinate-measuring-machine.glb", "svg": "svg/device/坐标测量机.svg", "build": "coordinate_measuring_machine"},
    {"id": "device__multi-axis-lathe", "name": "多轴车床",
     "glb": "glb/device/multi-axis-lathe.glb", "svg": "svg/device/多轴车床.svg", "build": "multi_axis_lathe"},
    {"id": "device__soybean-processing-system", "name": "大豆处理系统",
     "glb": "glb/device/soybean-processing-system.glb", "svg": "svg/device/大豆处理系统.svg", "build": "soybean_processing_system"},
    {"id": "device__stirring-emulsifier", "name": "搅拌乳化机",
     "glb": "glb/device/stirring-emulsifier.glb", "svg": "svg/device/搅拌乳化机.svg", "build": "stirring_emulsifier"},
    {"id": "device__cnc-coordinate-measuring-machine", "name": "数控坐标测量机",
     "glb": "glb/device/cnc-coordinate-measuring-machine.glb", "svg": "svg/device/数控坐标测量机.svg", "build": "cnc_coordinate_measuring_machine"},
    {"id": "schematic__agv-carrier", "name": "AGV-搬运车",
     "glb": "glb/schematic/agv-carrier.glb", "svg": "svg/schematic/AGV-搬运车.svg", "build": "agv_carrier"},
    {"id": "schematic__belt-scale", "name": "皮带秤",
     "glb": "glb/schematic/belt-scale.glb", "svg": "svg/schematic/皮带秤.svg", "build": "belt_scale"},
    {"id": "schematic__bucket-elevator", "name": "斗式提升机",
     "glb": "glb/schematic/bucket-elevator.glb", "svg": "svg/schematic/斗式提升机.svg", "build": "bucket_elevator_unit"},
    {"id": "schematic__cross-belt-sorter", "name": "交叉带分拣机",
     "glb": "glb/schematic/cross-belt-sorter.glb", "svg": "svg/schematic/交叉带分拣机.svg", "build": "cross_belt_sorter"},
    {"id": "schematic__palletizing-robot", "name": "码垛机器人",
     "glb": "glb/schematic/palletizing-robot.glb", "svg": "svg/schematic/码垛机器人.svg", "build": "palletizing_robot"},
    {"id": "schematic__pneumatic-conveying-unit", "name": "气力输送装置",
     "glb": "glb/schematic/pneumatic-conveying-unit.glb", "svg": "svg/schematic/气力输送装置.svg", "build": "pneumatic_conveying_unit"},
]


# ============================================================
# 补齐：立体货架 / 辊道 / 刮板 / 螺旋 / 皮带输送机
# ============================================================

def as_rs_rack():
    """立体货架：四根立柱 + 多层横梁 + 成排货位 + 顶部堆垛机导轨。"""
    k = Kit("立体货架")
    W, D, H, bays, levels = 2.0, 0.85, 1.8, 4, 4
    for sx in (-1, 1):
        for sy in (-1, 1):
            k.cyl(0.045, H, (sx * W / 2, sy * D / 2, H / 2), mat="dark",
                  name=f"post{sx}{sy}", verts=8)
    for lv in range(1, levels + 1):
        z = H * lv / levels
        for sy in (-1, 1):
            k.box((W, 0.06, 0.055), (0, sy * D / 2, z), mat="steel",
                  name=f"beam{lv}{sy}")
        # 货位隔板
        for b in range(bays):
            x = -W / 2 + W * (b + 0.5) / bays
            k.box((W / bays * 0.86, D * 0.92, 0.022), (x, 0, z + 0.03),
                  mat="accent", name=f"deck{lv}{b}")
    # 顶部堆垛机导轨
    k.box((W * 1.02, 0.05, 0.05), (0, 0, H + 0.10), mat="dark", name="rail")
    k.cyl(0.022, H, (0, 0, H / 2), mat="dark", name="mid_post", verts=8)
    # 立柱斜撑（每个开间的交叉支撑，货架才立得住）
    for b in range(bays):
        x0 = -W / 2 + W * b / bays
        x1 = x0 + W / bays
        for sy in (-1, 1):
            lib.beam(k, (x0, sy * D / 2, 0.05), (x1, sy * D / 2, H * 0.5),
                     0.05, mat="steel", name=f"bracea{b}{sy}")
            lib.beam(k, (x1, sy * D / 2, 0.05), (x0, sy * D / 2, H * 0.5),
                     0.05, mat="steel", name=f"braceb{b}{sy}")
    # 立柱地脚板
    for sx in (-1, 1):
        for sy in (-1, 1):
            k.box((0.18, 0.18, 0.03), (sx * W / 2, sy * D / 2, 0.015),
                  mat="dark", name=f"footplate{sx}{sy}")
    return k


def roller_conveyor_unit():
    """辊道输送机：密排钢辊 + 两侧边梁 + 支腿。"""
    k = Kit("辊道输送机")
    L, W, h = 2.4, 0.56, 0.72
    lib.roller_conveyor(k, (0, 0, 0), L=L, W=W, h=h, name="rc", n=11)
    # 传动机头：减速箱焊在侧边梁上，电机用法兰挂在减速箱端面。
    # 旧版把整组放在 (1.30, 0, 0.34)：x 已越过边梁端头（1.2）、下方又没支撑，
    # 电机整只飘在机器侧外。现在减速箱与边梁交叠，电机只挂在减速箱上。
    rol_x = L / 2 - L * (0.5 / 11)          # 最外侧辊的 x（仍在边梁跨度内）
    r_m, L_m, gb_w = 0.11, 0.26, 0.16
    gb_z = h - 0.13
    k.box((gb_w, 0.16, 0.24), (rol_x, W / 2, gb_z), mat="dark", name="gearbox")
    # 电机：轴心与减速箱同高，端面贴住减速箱外侧面
    m_cx = rol_x + gb_w / 2 + L_m / 2 - 0.02
    lib.motor(k, (m_cx, W / 2, gb_z), axis=(1, 0, 0), r=r_m, L=L_m, fins=4,
              name="drive")
    return k


def scraper_conveyor():
    """刮板输送机：密闭槽体 + 链条刮板 + 机头驱动 + 支腿。"""
    k = Kit("刮板输送机")
    L, W, H = 2.4, 0.44, 0.30
    k.box((L, W, H), (0, 0, 0.62), mat="shell", name="trough")
    k.box((L * 0.96, W * 0.86, 0.03), (0, 0, 0.62 + H / 2 - 0.02),
          mat="steel", name="chain")
    n = 8
    for i in range(n):
        x = -L / 2 + L * (i + 0.5) / n
        k.box((0.045, W * 0.82, H * 0.66), (x, 0, 0.62), mat="accent",
              name=f"scraper{i}")
    for sx in (-1, 1):
        k.box((0.10, W * 1.06, H * 1.06), (sx * L / 2, 0, 0.62), mat="dark",
              name=f"head{sx}")
    lib.motor(k, (L / 2 + 0.16, 0, 0.62), axis=(1, 0, 0), r=0.12, L=0.26,
              fins=4, name="drive")
    for i in range(3):
        x = -L / 2 + L * (i + 0.5) / 3
        for sy in (-1, 1):
            k.box((0.06, 0.06, 0.48), (x, sy * W / 2, 0.24), mat="dark",
                  name=f"leg{i}{sy}")
    return k


def screw_conveyor_unit():
    """螺旋输送机：U 型槽 + 螺旋轴 + 端部驱动 + 进出料口 + 支腿。"""
    k = Kit("螺旋输送机")
    lib.screw_conveyor(k, (0, 0, 0), L=2.4, r=0.19, h=0.62, name="sc")
    # 进料口（上）与出料口（下）
    k.pipe([(0.55, 0, 0.62 + 0.24), (0.55, 0, 0.62 + 0.46)], 0.10, mat="body",
           name="inlet")
    k.pipe([(-0.85, 0, 0.62 - 0.22), (-0.85, 0, 0.62 - 0.44)], 0.10, mat="body",
           name="outlet")
    return k


def belt_conveyor_unit():
    """皮带输送机（GLB）：长机架 + 皮带 + 端滚筒 + 托辊 + 支腿 + 导料槽。"""
    k = Kit("皮带输送机")
    lib.belt_conveyor(k, (0, 0, 0), L=2.4, W=0.54, h=0.74, name="bc", legs=4)
    # 两侧导料挡边
    for sy in (-1, 1):
        k.box((2.4, 0.035, 0.10), (0, sy * 0.27, 0.74 + 0.09), mat="accent",
              name=f"skirt{sy}")
    # 传动机头
    lib.motor(k, (-1.42, 0, 0.40), axis=(1, 0, 0), r=0.13, L=0.28, fins=5,
              name="drive")
    # 张紧尾轮
    k.cyl(0.10, 0.06, (1.26, 0, 0.74), axis=(0, 1, 0), mat="steel",
          name="tension", verts=20)
    return k


MODELS += [
    {"id": "schematic__as-rs-rack", "name": "立体货架",
     "glb": "glb/schematic/as-rs-rack.glb", "svg": "svg/schematic/立体货架.svg", "build": "as_rs_rack"},
    {"id": "schematic__roller-conveyor", "name": "辊道输送机",
     "glb": "glb/schematic/roller-conveyor.glb", "svg": "svg/schematic/辊道输送机.svg", "build": "roller_conveyor_unit"},
    {"id": "schematic__scraper-conveyor", "name": "刮板输送机",
     "glb": "glb/schematic/scraper-conveyor.glb", "svg": "svg/schematic/刮板输送机.svg", "build": "scraper_conveyor"},
    {"id": "schematic__screw-conveyor", "name": "螺旋输送机",
     "glb": "glb/schematic/screw-conveyor.glb", "svg": "svg/schematic/螺旋输送机.svg", "build": "screw_conveyor_unit"},
    {"id": "conveyor__belt-conveyor", "name": "皮带输送机",
     "glb": "glb/conveyor/belt-conveyor.glb", "svg": "svg/conveyor/belt-conveyor.svg",
     "build": "belt_conveyor_unit"},
]
