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
    """去毛刺机：前开口 C 型床身 + 腔内回转工作台 + 可见砂轮 + 电控柜 + 集尘口。

    这里踩过两个坑，都记在这：
    1. 旧版做成「台面 + 立柱 + 悬臂 + 末端锥形罩」，渲出来像台灯 —— 砂轮被锥罩
       整个包住看不见，名字里的「去毛刺」没有任何视觉证据。
    2. 第二版把砂轮塞进一个**实心箱体**里，而主轴中心 z 反而高于箱体顶面
       （sp_z = 0.755 > z_top = 0.72），于是砂轮跑到机顶去了，还是在腔外。

    现在改成前开口的 C 型床身（后壁 + 两侧壁 + 顶梁，正面敞开），
    工作台与砂轮都落在腔内 z 区间内，正面能直接看到砂轮下半 —
    防护罩只包上半，这是磨床/去毛刺机最核心的识别特征。
    """
    k = Kit("去毛刺机")
    bw, bd, bh = 0.88, 0.62, 0.60      # 床身外廓（宽 X、深 Y、高 Z）
    wt = 0.06                          # 壁板厚
    lib.plinth(k, bw + 0.16, bd + 0.16, z_top=0.10, mat="dark", name="base")
    z0 = 0.10
    z_top = z0 + bh

    # ---- 床身：后壁 + 左右侧壁 + 顶梁（正面敞开，腔体可见）----
    k.box((bw, wt, bh), (0, bd / 2 - wt / 2, z0 + bh / 2), mat="body",
          name="wall_back")
    for s_ in (-1, 1):
        k.box((wt, bd, bh), (s_ * (bw / 2 - wt / 2), 0, z0 + bh / 2),
              mat="body", name=f"wall_side{s_:+}")
    k.box((bw, bd, wt), (0, 0, z_top - wt / 2), mat="body", name="wall_top")
    # 腔体底板（工作台就坐在这上面）
    k.box((bw - 2 * wt, bd - wt, 0.05), (0, -wt / 2, z0 + 0.075), mat="dark",
          name="cavity_floor")

    # ---- 腔内：回转工作台 + 夹具 + 工件（台面在腔体下部）----
    tbl_h = 0.15
    tbl_z = z0 + 0.10                  # 工作台底面
    tbl_x = -bw * 0.16                 # 往左让出砂轮位
    k.cyl(0.155, tbl_h, (tbl_x, -0.04, tbl_z + tbl_h / 2), axis=(0, 0, 1),
          mat="steel", name="rotary_tbl", verts=28)
    k.cyl(0.170, 0.022, (tbl_x, -0.04, tbl_z + tbl_h + 0.004), axis=(0, 0, 1),
          mat="accent", name="tbl_ring", verts=28)
    wrk_z = tbl_z + tbl_h + 0.015
    k.box((0.19, 0.13, 0.085), (tbl_x, -0.04, wrk_z + 0.0425), mat="steel",
          name="fixture")
    k.box((0.12, 0.085, 0.060), (tbl_x, -0.04, wrk_z + 0.115), mat="body",
          name="workpiece")

    # ---- 磨头：吊在顶梁下、伸进腔内，砂轮盘面朝正前（盘磨式去毛刺）----
    # 砂轮轴向取 Y（盘面在 XZ 平面）—— 正面看是一个完整圆盘，一眼认出是砂轮；
    # 若轴向取 X，正面只能看到薄薄一圈轮缘，渲出来像根弯管。
    gr_x = bw * 0.10                   # 砂轮中心 X（略偏右，让开回转台）
    gr_y = -0.02
    wz = wrk_z + 0.175                 # 砂轮中心高度：轮底压到工件顶面附近
    k.box((0.20, 0.20, 0.16), (gr_x, 0.02, z_top - 0.08 - 0.0), mat="dark",
          name="spindle_box")          # 磨头箱体：顶面压进顶梁
    k.cyl(0.048, 0.16, (gr_x, 0.02, z_top - 0.16), axis=(0, 0, 1),
          mat="steel", name="spindle_hub", verts=20)
    # 砂轮本体 + 两侧夹盘 + 芯轴（轴向 Y，盘面朝前）
    k.cyl(0.140, 0.075, (gr_x, gr_y, wz), axis=(0, 1, 0), mat="dark",
          name="grind_wheel", verts=36)
    for s_ in (-1, 1):
        k.cyl(0.072, 0.022, (gr_x, gr_y + s_ * 0.048, wz), axis=(0, 1, 0),
              mat="steel", name=f"wheel_fl{s_:+}", verts=24)
    k.cyl(0.028, 0.20, (gr_x, gr_y, wz), axis=(0, 1, 0), mat="steel",
          name="wheel_arbor", verts=14)
    # 主轴从磨头箱垂直落到砂轮上端（把箱体与砂轮连成一体）
    k.cyl(0.040, wz - (z_top - 0.16), (gr_x, 0.02, (wz + z_top - 0.16) / 2),
          axis=(0, 0, 1), mat="steel", name="spindle_col", verts=18)
    # 上半圆防护罩：只包上半 → 砂轮下半露在腔里，这是磨削设备的核心识别特征
    k.cyl(0.172, 0.105, (gr_x, gr_y, wz + 0.048), axis=(0, 1, 0),
          mat="shell", name="guard_up", verts=30)
    k.box((0.35, 0.115, 0.026), (gr_x, gr_y, wz + 0.168), mat="shell",
          name="guard_top")
    # 罩子两侧挡板（贴砂轮两侧，不封底）
    for s_ in (-1, 1):
        k.box((0.34, 0.012, 0.17), (gr_x, gr_y + s_ * 0.058, wz + 0.075),
              mat="shell", name=f"guard_side{s_:+}")

    # ---- 电控柜：贴后壁外侧，柜底落地 ----
    cab_h = 1.00
    lib.cabinet(k, (0, bd / 2 + 0.14, 0.0), w=0.42, d=0.24, h=cab_h, name="ccab")

    # ---- 集尘接口：从顶梁伸出的斜管 + 法兰 ----
    k.nozzle(0.042, [(bw * 0.30, 0.10, z_top - 0.03),
                     (bw * 0.30, 0.10, z_top + 0.18),
                     (bw * 0.48, 0.20, z_top + 0.28)],
             mat="shell", name="dust", n_bolts=4)

    # ---- 顶梁上：操作面板（悬臂 + 屏幕 + 急停）----
    k.cyl(0.022, 0.26, (-bw * 0.28, -bd * 0.30, z_top + 0.13),
          axis=(0, 0, 1), mat="steel", name="panel_arm", verts=12)
    k.box((0.22, 0.09, 0.15), (-bw * 0.28, -bd * 0.36, z_top + 0.30),
          mat="dark", name="panel")
    k.box((0.165, 0.018, 0.10), (-bw * 0.28, -bd * 0.41, z_top + 0.30),
          mat="accent", name="panel_screen")
    k.cyl(0.016, 0.028, (-bw * 0.28 + 0.078, -bd * 0.41, z_top + 0.245),
          axis=(0, 1, 0), mat="accent", name="estop", verts=14)

    # ---- 底部四个调平脚（落地，压在底板下沿）----
    for dx in (-1, 1):
        for dy in (-1, 1):
            k.cyl(0.045, 0.05,
                  (dx * (bw / 2 - 0.09), dy * (bd / 2 - 0.07), 0.025),
                  axis=(0, 0, 1), mat="steel", name=f"lvl{dx}{dy}", verts=14)
    return k


def coordinate_measuring_machine():
    """坐标测量机（龙门 CMM）：花岗岩平台 + 双立柱 + 柱顶横梁 + X 滑架 + Z 滑枕 + 测头。

    旧版测针又细又长、垂到接近平台，整体读起来像「悬挂的摆锤/秋千」。
    现在 Z 滑枕做成短粗方箱（不是细杆），测针短、尖端离平台留 0.1 的间隙，
    平台上摆被测工件 + 标准球，形成「正在测量」的关系。
    """
    k = Kit("坐标测量机")
    # ---- 1. 花岗岩平台 + 四个调平脚（落地）----
    px, py, pt = 1.30, 0.86, 0.20
    for dx in (-1, 1):
        for dy in (-1, 1):
            k.cyl(0.060, 0.06, (dx * (px / 2 - 0.14), dy * (py / 2 - 0.12), 0.03),
                  axis=(0, 0, 1), mat="dark", name=f"foot{dx}{dy}", verts=16)
    k.box((px, py, pt), (0, 0, 0.06 + pt / 2), mat="dark", name="granite")
    pt_top = 0.06 + pt

    # ---- 2. 两根立柱：方箱截面机床立柱（圆细柱会被读成秋千架支腿）----
    col_w, col_h = 0.135, 0.80
    col_y = py / 2 - col_w / 2 - 0.05
    for s_ in (-1, 1):
        # 柱靴：压在平台顶面，比柱身宽一圈
        k.box((col_w * 1.5, col_w * 1.5, 0.045),
              (0, s_ * col_y, pt_top - 0.015), mat="dark",
              name=f"colbase{s_:+}")
        k.box((col_w, col_w, col_h),
              (0, s_ * col_y, pt_top - 0.02 + col_h / 2), mat="body",
              name=f"col{s_:+}")
        # 柱身上的导轨面（薄板，强化「立柱是导轨基座」的语义）
        k.box((col_w * 0.55, 0.012, col_h * 0.86),
              (0, s_ * (col_y - col_w / 2 - 0.007),
               pt_top - 0.02 + col_h / 2), mat="steel",
              name=f"colrail{s_:+}")
    beam_z = pt_top - 0.02 + col_h

    # ---- 3. 横梁：箱形梁，搭在两柱顶（梁端压进柱顶 0.015）----
    beam_h, beam_w = 0.125, 0.195
    k.box((beam_w, 2 * col_y + col_w, beam_h),
          (0, 0, beam_z + beam_h / 2 - 0.015), mat="body", name="beam")
    # 梁上的 X 向导轨（两条，嵌在梁顶面内，不外挑）
    for s_ in (-1, 1):
        k.box((0.022, 2 * col_y + col_w * 0.8, 0.020),
              (s_ * beam_w * 0.30, 0, beam_z + beam_h - 0.022), mat="steel",
              name=f"rail_y{s_:+}")
    # 横梁两端限位挡块（小、紧贴梁端，避免读成「面板」）
    for s_ in (-1, 1):
        k.box((0.070, 0.024, 0.080), (0, s_ * (col_y + col_w / 2 + 0.010),
                                      beam_z + beam_h / 2),
              mat="dark", name=f"stop{s_:+}")

    # ---- 4. X 滑架（骑在横梁上）+ 短粗 Z 滑枕 ----
    # 滑枕是「短粗方箱」而不是细杆：旧版 ram_w=0.085 / ram_h=0.30 渲出来像
    # 一根白细杆吊着，整体读成摆锤。截面放大 + 高度压短后才是 CMM 的滑枕。
    car_x = 0.06
    car_z = beam_z + beam_h + 0.045
    k.box((0.20, 0.26, 0.115), (car_x, 0, car_z), mat="steel", name="carriage")
    ram_w, ram_h = 0.135, 0.215
    ram_top = car_z - 0.058
    k.box((ram_w, ram_w, ram_h), (car_x, 0, ram_top - ram_h / 2),
          mat="body", name="z_ram")
    # 滑枕两侧导轨压条（贴面，强化「滑枕在导轨上」的语义）
    for s_ in (-1, 1):
        k.box((0.016, ram_w * 0.62, ram_h * 0.86),
              (car_x + s_ * (ram_w / 2 + 0.008), 0, ram_top - ram_h / 2),
              mat="steel", name=f"ram_way{s_:+}")

    # ---- 5. 测头：测座（略宽于滑枕）+ 短测针 + 红宝石球 ----
    head_z = ram_top - ram_h
    k.box((ram_w * 1.20, ram_w * 1.20, 0.055), (car_x, 0, head_z - 0.027),
          mat="dark", name="probe_head")
    k.box((ram_w * 0.55, ram_w * 0.55, 0.045), (car_x, 0, head_z - 0.076),
          mat="steel", name="probe_knuckle")
    sty_len = 0.085
    sty_top = head_z - 0.098
    k.cyl(0.009, sty_len, (car_x, 0, sty_top - sty_len / 2), axis=(0, 0, 1),
          mat="steel", name="stylus", verts=12)
    tip_z = sty_top - sty_len - 0.013
    k.sphere(0.015, (car_x, 0, tip_z), mat="accent", name="ruby", segs=18,
             rings=10)

    # ---- 6. 平台上：被测工件 + 标准球 + 量块（在测头正下方一带）----
    wk_z = pt_top
    k.box((0.24, 0.18, 0.075), (car_x, 0, wk_z + 0.0375), mat="steel",
          name="workpiece")
    k.box((0.16, 0.12, 0.030), (car_x, 0, wk_z + 0.09), mat="body",
          name="wp_top")
    # 标准球（带支座）
    k.cyl(0.035, 0.055, (-0.30, 0.16, wk_z + 0.0275), axis=(0, 0, 1),
          mat="dark", name="ball_stand", verts=18)
    k.sphere(0.040, (-0.30, 0.16, wk_z + 0.082), mat="steel", name="cal_ball",
             segs=22, rings=12)
    # 量块组
    for i in range(3):
        k.box((0.13, 0.05, 0.022), (-0.34, -0.18, wk_z + 0.011 + i * 0.023),
              mat="steel", name=f"gauge{i}")

    # ---- 7. 拖链（横梁到滑架）+ 平台侧面吊装孔 ----
    k.box((0.55, 0.055, 0.045), (-0.10, -0.02, car_z + 0.075), mat="dark",
          name="drag_chain")
    for s_ in (-1, 1):
        k.cyl(0.020, 0.05, (s_ * (px / 2 - 0.02), 0, pt_top - pt * 0.5),
              axis=(1, 0, 0), mat="dark", name=f"lift{s_:+}", verts=14)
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
    """数控坐标测量机：龙门 CMM + 防护围栏 + 独立电控柜 + 悬臂操作屏 + 导轨护罩。

    与「坐标测量机」的区别就是这一整套数控外围：围栏、柜、屏、三色灯、气源。
    旧版只有 12 个零件（748 tris），完全读不出「数控」，而且电机罩坐在横梁上
    根本不像真机。现在把外围做全，横梁上只留滑架与滑枕。
    """
    k = Kit("数控坐标测量机")
    # ---- 1. 花岗岩平台 + 调平脚 ----
    px, py, pt = 1.34, 0.90, 0.22
    for dx in (-1, 1):
        for dy in (-1, 1):
            k.cyl(0.062, 0.06, (dx * (px / 2 - 0.15), dy * (py / 2 - 0.13), 0.03),
                  axis=(0, 0, 1), mat="dark", name=f"foot{dx}{dy}", verts=16)
    k.box((px, py, pt), (0, 0, 0.06 + pt / 2), mat="dark", name="granite")
    pt_top = 0.06 + pt

    # ---- 2. 龙门：方箱立柱 + 柱顶箱形横梁（与普通 CMM 同构，便于对照）----
    col_w, col_h = 0.140, 0.78
    col_y = py / 2 - col_w / 2 - 0.05
    for s_ in (-1, 1):
        k.box((col_w * 1.5, col_w * 1.5, 0.045), (0, s_ * col_y, pt_top - 0.015),
              mat="dark", name=f"colbase{s_:+}")
        k.box((col_w, col_w, col_h), (0, s_ * col_y, pt_top - 0.02 + col_h / 2),
              mat="body", name=f"col{s_:+}")
    beam_z = pt_top - 0.02 + col_h
    beam_h, beam_w = 0.130, 0.200
    k.box((beam_w, 2 * col_y + col_w, beam_h),
          (0, 0, beam_z + beam_h / 2 - 0.015), mat="body", name="beam")
    # 梁前侧的 X 向伸缩护罩（折棚：几片斜置薄板交替）
    for i in range(5):
        k.box((0.030, 0.115, 0.075),
              (-0.16 + i * 0.075, -col_y - col_w * 0.30,
               beam_z + beam_h * 0.55), mat="shell", name=f"bellows{i}")

    # ---- 3. 滑架 + 短粗 Z 滑枕 + 测头（与普通 CMM 同尺寸，便于对照）----
    car_z = beam_z + beam_h + 0.045
    k.box((0.21, 0.27, 0.115), (0, 0, car_z), mat="steel", name="carriage")
    ram_w, ram_h = 0.140, 0.225
    ram_top = car_z - 0.058
    k.box((ram_w, ram_w, ram_h), (0, 0, ram_top - ram_h / 2), mat="body",
          name="z_ram")
    for s_ in (-1, 1):
        k.box((0.016, ram_w * 0.62, ram_h * 0.86),
              (s_ * (ram_w / 2 + 0.008), 0, ram_top - ram_h / 2),
              mat="steel", name=f"ram_way{s_:+}")
    head_z = ram_top - ram_h
    k.box((ram_w * 1.20, ram_w * 1.20, 0.058), (0, 0, head_z - 0.029),
          mat="dark", name="probe_head")
    k.box((ram_w * 0.55, ram_w * 0.55, 0.046), (0, 0, head_z - 0.081),
          mat="steel", name="probe_knuckle")
    sty_len = 0.090
    sty_top = head_z - 0.104
    k.cyl(0.009, sty_len, (0, 0, sty_top - sty_len / 2), axis=(0, 0, 1),
          mat="steel", name="stylus", verts=12)
    k.sphere(0.015, (0, 0, sty_top - sty_len - 0.014), mat="accent", name="ruby",
             segs=18, rings=10)

    # ---- 4. 平台上工件 ----
    k.box((0.26, 0.20, 0.08), (0, 0, pt_top + 0.04), mat="steel",
          name="workpiece")
    k.box((0.17, 0.13, 0.032), (0, 0, pt_top + 0.096), mat="body", name="wp_top")
    k.cyl(0.036, 0.055, (-0.32, 0.17, pt_top + 0.0275), axis=(0, 0, 1),
          mat="dark", name="ball_stand", verts=18)
    k.sphere(0.042, (-0.32, 0.17, pt_top + 0.084), mat="steel", name="cal_ball",
             segs=22, rings=12)

    # ---- 5. 防护围栏：四角立柱 + 顶部框架 + 三面挡板 + 正面门 ----
    fr_x, fr_y, fr_h = px / 2 + 0.14, py / 2 + 0.14, 0.46
    fence_z = pt_top + fr_h
    for sx_ in (-1, 1):
        for sy_ in (-1.0, 1.0):
            k.box((0.035, 0.035, fr_h), (sx_ * fr_x, sy_ * fr_y,
                                         pt_top + fr_h / 2),
                  mat="dark", name=f"fpost{sx_:+}{sy_:+}")
    # 顶部框架（4 根，互相搭接）
    for sy_ in (-1, 1):
        k.box((2 * fr_x + 0.035, 0.032, 0.032), (0, sy_ * fr_y, fence_z),
              mat="accent", name=f"frail{sy_:+}")
    for sx_ in (-1, 1):
        k.box((0.032, 2 * fr_y + 0.035, 0.032), (sx_ * fr_x, 0, fence_z),
              mat="accent", name=f"frailx{sx_:+}")
    # 三面挡板（后 + 左右），底部贴平台顶面
    k.box((2 * fr_x, 0.014, fr_h), (0, fr_y, pt_top + fr_h / 2), mat="glass",
          name="fback")
    for sx_ in (-1, 1):
        k.box((0.014, 2 * fr_y, fr_h), (sx_ * fr_x, 0, pt_top + fr_h / 2),
              mat="glass", name=f"fside{sx_:+}")
    # 正面防护门（两扇，带把手）
    for sx_ in (-1, 1):
        k.box((fr_x * 0.94, 0.016, fr_h * 0.92), (sx_ * fr_x * 0.48, -fr_y,
                                                 pt_top + fr_h * 0.47),
              mat="glass", name=f"fdoor{sx_:+}")
        k.box((0.020, 0.028, 0.10), (sx_ * 0.035, -fr_y - 0.020,
                                     pt_top + fr_h * 0.50),
              mat="steel", name=f"fdh{sx_:+}")

    # ---- 6. 独立电控柜：落地，紧贴围栏右侧 ----
    cab_h = 1.10
    cx = fr_x + 0.26
    lib.cabinet(k, (cx, 0.05, 0.0), w=0.46, d=0.34, h=cab_h, name="ccab")
    # 柜门上的屏幕 + 键盘 + 散热百叶
    k.box((0.22, 0.016, 0.15), (cx, 0.05 - 0.18, cab_h * 0.66), mat="accent",
          name="ccab_scr")
    k.box((0.20, 0.030, 0.045), (cx, 0.05 - 0.19, cab_h * 0.50), mat="steel",
          name="ccab_kbd")
    for i in range(4):
        k.box((0.20, 0.014, 0.012), (cx, 0.05 - 0.177, cab_h * 0.16 + i * 0.030),
              mat="dark", name=f"ccab_lv{i}")

    # ---- 7. 悬臂操作屏：从柜顶伸出，屏幕朝向正面 ----
    arm_z = cab_h + 0.10
    k.cyl(0.022, 0.30, (cx, 0.05, cab_h + 0.05), axis=(0, 0, 1), mat="steel",
          name="arm_v", verts=12)
    k.cyl(0.020, 0.34, (cx - 0.17, 0.05, arm_z), axis=(1, 0, 0), mat="steel",
          name="arm_h", verts=12)
    k.box((0.26, 0.05, 0.19), (cx - 0.36, 0.05, arm_z), mat="dark", name="hmi")
    k.box((0.21, 0.016, 0.14), (cx - 0.36, 0.05 - 0.030, arm_z), mat="accent",
          name="hmi_scr")

    # ---- 8. 三色报警灯（围栏角柱顶）+ 气源三联件 ----
    lamp_z = fence_z + 0.03
    k.cyl(0.016, 0.10, (fr_x, fr_y, lamp_z + 0.05), axis=(0, 0, 1),
          mat="steel", name="lamp_pole", verts=12)
    for i, m in enumerate(("accent", "body", "dark")):
        k.cyl(0.028, 0.036, (fr_x, fr_y, lamp_z + 0.118 + i * 0.038),
              axis=(0, 0, 1), mat=m, name=f"lamp{i}", verts=18)
    # 气源三联件：挂在柜侧面（两块滤杯 + 一根横管）
    for i, dz in enumerate((0.30, 0.44)):
        k.cyl(0.030, 0.09, (cx + 0.24, 0.05, dz), axis=(0, 0, 1),
              mat="glass", name=f"aircup{i}", verts=16)
    k.cyl(0.014, 0.20, (cx + 0.24, 0.05, 0.20), axis=(0, 0, 1), mat="steel",
          name="airpipe", verts=12)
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
