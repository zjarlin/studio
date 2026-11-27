"""流体 B 批次：18 个罐类/换热类设备（tank/heat），2 个产出 GLB。

GLB 只产出：tank__stirred-reactor、heat__cooling-tower。
其余仅产出等轴测 SVG。
"""
from kit import Kit
import lib
import math

TAU = 2 * math.pi

MODELS = [
    # ---- tank：SVG only ----
    {"id": "tank__tank-control-cabinet-skid", "name": "储罐控制柜机组",
     "glb": None, "svg": "svg/tank/储罐控制柜机组.svg", "build": "tank_control_cabinet_skid"},
    {"id": "tank__horizontal-tank-saddle", "name": "卧式储罐·鞍座",
     "glb": None, "svg": "svg/tank/卧式储罐-鞍座.svg", "build": "horizontal_tank_saddle"},
    {"id": "tank__horizontal-tank-top-nozzle", "name": "卧式储罐·顶部接管",
     "glb": None, "svg": "svg/tank/卧式储罐-顶部接管.svg", "build": "horizontal_tank_top_nozzle"},
    {"id": "tank__horizontal-pressure-tank-manhole", "name": "卧式压力罐·人孔",
     "glb": None, "svg": "svg/tank/卧式压力罐-人孔.svg", "build": "horizontal_pressure_tank_manhole"},
    {"id": "tank__horizontal-heat-exchange-tank", "name": "卧式换热罐",
     "glb": None, "svg": "svg/tank/卧式换热罐.svg", "build": "horizontal_heat_exchange_tank"},
    {"id": "tank__horizontal-tank-skid-motor", "name": "卧式罐机组·带电机",
     "glb": None, "svg": "svg/tank/卧式罐机组-带电机.svg", "build": "horizontal_tank_skid_motor"},
    {"id": "tank__fermenter", "name": "发酵罐",
     "glb": None, "svg": "svg/tank/发酵罐.svg", "build": "fermenter"},
    {"id": "tank__vertical-cone-bottom-tank", "name": "尖锥底立式罐",
     "glb": None, "svg": "svg/tank/尖锥底立式罐.svg", "build": "vertical_cone_bottom_tank"},
    # ---- tank：GLB ----
    {"id": "tank__stirred-reactor", "name": "搅拌反应釜",
     "glb": "glb/tank/stirred-reactor.glb", "svg": "svg/tank/stirred-reactor.svg",
     "build": "stirred_reactor"},
    # ---- heat：SVG only ----
    {"id": "heat__u-tube-heat-exchanger", "name": "U型管换热器",
     "glb": None, "svg": "svg/heat/U型管换热器.svg", "build": "u_tube_heat_exchanger"},
    {"id": "heat__portable-cooler", "name": "便携式冷却器",
     "glb": None, "svg": "svg/heat/便携式冷却器.svg", "build": "portable_cooler"},
    {"id": "heat__cooler", "name": "冷却器",
     "glb": None, "svg": "svg/heat/冷却器.svg", "build": "cooler"},
    {"id": "heat__horizontal-flameless-thermal-oxidizer", "name": "卧式无焰热氧化器",
     "glb": None, "svg": "svg/heat/卧式无焰热氧化器.svg", "build": "horizontal_flameless_thermal_oxidizer"},
    {"id": "heat__horizontal-steam-generator", "name": "卧式蒸汽发生器",
     "glb": None, "svg": "svg/heat/卧式蒸汽发生器.svg", "build": "horizontal_steam_generator"},
    {"id": "heat__horizontal-shell-tube-exchanger", "name": "卧式管壳换热器",
     "glb": None, "svg": "svg/heat/卧式管壳换热器.svg", "build": "horizontal_shell_tube_exchanger"},
    {"id": "heat__horizontal-tank-cooler", "name": "卧式罐式冷却器",
     "glb": None, "svg": "svg/heat/卧式罐式冷却器.svg", "build": "horizontal_tank_cooler"},
    {"id": "heat__hyperbolic-cooling-tower", "name": "双曲线冷却塔",
     "glb": None, "svg": "svg/heat/双曲线冷却塔.svg", "build": "hyperbolic_cooling_tower"},
    # ---- heat：GLB ----
    {"id": "heat__cooling-tower", "name": "冷却塔",
     "glb": "glb/heat/cooling-tower.glb", "svg": "svg/heat/cooling-tower.svg",
     "build": "cooling_tower"},
]


# ============================================================
# TANK
# ============================================================

def tank_control_cabinet_skid():
    """储罐控制柜机组：钢制撬座（型钢底架+地脚）→ 立式小储罐（椭圆封头、人孔、顶部接管+法兰、液位计接口、侧面爬梯）→ 同撬上的电控柜（门缝、把手、显示屏、散热百叶、底座）→ 罐与柜之间管束（阀门/法兰）→ 电机泵组。全部坐在撬座顶面上，不许悬空。"""
    k = Kit("储罐控制柜机组")

    # === 1. 撬座：简化型钢底架 + 四角地脚 ===
    skid_w, skid_d = 2.8, 1.4
    skid_h = 0.22
    # 底架：周边梁 + 中间横梁（共 10 根梁）
    lib.frame(k, -skid_w/2, skid_w/2, -skid_d/2, skid_d/2, 0.0, w=0.08, mat="dark", name="skid_fr")
    lib.frame(k, -skid_w/2, skid_w/2, -skid_d/2, skid_d/2, skid_h, w=0.08, mat="dark", name="skid_fr_u")
    lib.beam(k, (-skid_w/2, 0, skid_h/2), (skid_w/2, 0, skid_h/2), w=0.07, mat="dark", name="skid_mid")
    lib.beam(k, (0, -skid_d/2, skid_h/2), (0, skid_d/2, skid_h/2), w=0.07, mat="dark", name="skid_mid2")
    # 四角地脚垫
    for dx in (-1, 1):
        for dy in (-1, 1):
            k.box((0.18, 0.14, 0.05),
                  (dx * (skid_w/2 - 0.1), dy * (skid_d/2 - 0.08), skid_h + 0.025),
                  mat="steel", name=f"skid_p{dx}{dy}")

    z_top = skid_h

    # === 2. 立式小储罐（左侧）===
    tank_r = 0.38
    tank_h = 1.8
    tank_cx = -skid_w * 0.28
    tank_cy = 0.0
    lib.tank_vertical(k, (tank_cx, tank_cy, z_top), r=tank_r, h=tank_h,
                      mat="shell", name="vessel",
                      top="ellipse", bottom="ellipse", legs_h=0.0, rail=False)
    tank_top_z = z_top + tank_h + tank_r * 0.5

    # 顶部人孔
    k.cyl(0.12, 0.05, (tank_cx, tank_cy, tank_top_z - 0.03),
          mat="steel", name="vessel_mh", verts=16)
    k.torus(0.13, 0.018, (tank_cx, tank_cy, tank_top_z),
            mat="steel", name="vessel_mhr", major=16, minor=6)

    # 顶部中心接管 + 法兰
    k.nozzle(0.06, [(tank_cx, tank_cy, tank_top_z + 0.02),
                     (tank_cx, tank_cy, tank_top_z + 0.30)],
             mat="body", name="vessel_top_noz", n_bolts=4)

    # 侧面液位计接管（仅一个）
    k.nozzle(0.035,
             [(tank_cx + tank_r, tank_cy, z_top + tank_h * 0.6),
              (tank_cx + tank_r + 0.1, tank_cy, z_top + tank_h * 0.6),
              (tank_cx + tank_r + 0.1, tank_cy + 0.2, z_top + tank_h * 0.6)],
             mat="body", name="vessel_lg", n_bolts=4)

    # 侧面爬梯（简化：两根立柱 + 4 根横档）
    rail_r = 0.018
    ladder_x = tank_cx + tank_r + 0.05
    ladder_bot = z_top + 0.2
    ladder_top = z_top + tank_h - 0.1
    k.cyl(rail_r, ladder_top - ladder_bot,
          (ladder_x, tank_cy - 0.15, (ladder_bot + ladder_top)/2),
          axis=(0, 0, 1), mat="steel", name="ladder_l", verts=6)
    k.cyl(rail_r, ladder_top - ladder_bot,
          (ladder_x, tank_cy + 0.15, (ladder_bot + ladder_top)/2),
          axis=(0, 0, 1), mat="steel", name="ladder_r", verts=6)
    for i in range(4):
        zr = ladder_bot + (ladder_top - ladder_bot) * (i + 0.5) / 4
        k.cyl(0.014, 0.3,
              (ladder_x, tank_cy, zr), axis=(0, 1, 0),
              mat="steel", name=f"ladder_rg{i}", verts=6)

    # === 3. 电控柜（右侧）===
    cab_w, cab_d, cab_h = 0.75, 0.45, 1.45
    cab_cx = skid_w * 0.30
    cab_cy = 0.0
    cab_base_z = z_top + 0.05
    # 柜底座
    k.box((cab_w * 1.06, cab_d * 1.06, 0.05),
          (cab_cx, cab_cy, cab_base_z + 0.025),
          mat="dark", name="cab_base")
    # 柜体（用 lib.cabinet 但只生成主体，不加额外细节）
    lib.cabinet(k, (cab_cx, cab_cy, cab_base_z + 0.05),
                w=cab_w, d=cab_d, h=cab_h, name="cab")

    # === 4. 罐与柜之间单根管束（带法兰）===
    pipe_y = tank_cy + 0.3
    pipe_z = z_top + tank_h * 0.5
    k.pipe([(tank_cx + tank_r, pipe_y, pipe_z),
            (cab_cx - cab_w/2, pipe_y, pipe_z)],
           0.045, mat="body", name="pipe_main")
    k.flange(0.07, (tank_cx + tank_r + 0.08, pipe_y, pipe_z),
             axis=(1, 0, 0), mat="steel", name="pipe_fl_t", n_bolts=4)
    k.flange(0.07, (cab_cx - cab_w/2 - 0.08, pipe_y, pipe_z),
             axis=(-1, 0, 0), mat="steel", name="pipe_fl_c", n_bolts=4)

    # === 5. 电机泵组（简化）===
    pump_cx = 0.1
    pump_cy = -skid_d * 0.35
    pump_z = z_top + 0.06
    # 泵体
    lib.pump_volute(k, (pump_cx, pump_cy, pump_z + 0.1),
                    axis=(1, 0, 0), r=0.15, th=0.12, out="up", name="pump")
    # 电机
    lib.motor(k, (pump_cx - 0.35, pump_cy, pump_z + 0.1),
              axis=(1, 0, 0), r=0.12, L=0.35, fins=4, mat="body",
              name="pump_m", base=z_top)

    return k


def horizontal_tank_saddle():
    """卧式储罐·鞍座：卧式筒体（两端椭圆封头）→ 两个鞍座（弧形托板包住筒体下半，下面有底板、腹板、加强筋）
    → 顶部人孔+法兰 → 顶部接管 → 侧向液位计/接管 → 端部封头上的接管。鞍座必须真的托住筒体（弧面与筒体外壁贴合）。"""
    k = Kit("卧式储罐·鞍座")

    tank_r = 0.55
    tank_L = 2.2
    tank_c = (0.0, 0.0, 0.55)  # 筒体中心
    axis = (1, 0, 0)  # 沿 X 轴

    # === 1. 罐体：筒体 + 两端椭圆封头（用 revolve）===
    # profile: (r, z) in local coords where z is along axis
    prof = []
    # 左封头（椭圆）
    prof += [(tank_r * math.sin(math.pi/2 * i/6),
              -tank_L/2 - tank_r * 0.5 * math.cos(math.pi/2 * i/6))
             for i in range(7)]
    # 筒体直段
    prof += [(tank_r, -tank_L/2), (tank_r, tank_L/2)]
    # 右封头（椭圆）
    prof += [(tank_r * math.cos(math.pi/2 * i/6),
              tank_L/2 + tank_r * 0.5 * math.sin(math.pi/2 * i/6))
             for i in range(1, 7)] + [(0.0, tank_L/2 + tank_r * 0.5)]
    k.revolve(prof, c=tank_c, axis=axis, mat="shell", name="tank", segs=40)

    # === 2. 两个鞍座（位于筒体 0.25L 和 0.75L 处，即距中心 ±0.25*L）===
    saddle_positions = [-tank_L * 0.25, tank_L * 0.25]
    saddle_arc_deg = 140  # 抱住底部 140 度（从 -70° 到 +70°，以底部为 0°）
    n_arc_segments = 10  # 弧形托板分多少块拼

    for si, sx in enumerate(saddle_positions):
        saddle_c = (tank_c[0] + sx, tank_c[1], tank_c[2])
        z_bottom = tank_c[2] - tank_r  # 筒体最底点 z

        # 2a. 弧形托板：沿筒体外壁摆小块箱体拼成弧面
        for i in range(n_arc_segments):
            ang = math.radians(-saddle_arc_deg/2 + (i + 0.5) * saddle_arc_deg / n_arc_segments)
            # 切点在筒体表面
            ty = tank_r * math.sin(ang)
            tz = tank_c[2] - tank_r * math.cos(ang)
            # 托板向外延伸 60mm，向下延伸到地面附近
            plate_th = 0.03
            plate_w = tank_L * 0.18  # 沿轴向宽度
            plate_h = (tank_c[2] - z_bottom) * 0.6 + 0.05  # 高度覆盖从切点向下
            # 托板中心
            px = saddle_c[0]
            py = saddle_c[1] + ty
            pz = saddle_c[2] - (tank_r - tz) / 2 - plate_h/2
            # 旋转使托板法线指向筒体中心
            k.box((plate_w, plate_th, plate_h),
                  (px, py, pz),
                  rot=(ang, 0, 0), mat="dark", name=f"sd{si}_arc{i}")

        # 2b. 底板（平放在 z=0 附近，支撑托板）
        base_w = tank_L * 0.20
        base_d = tank_r * 1.6
        base_th = 0.06
        k.box((base_w, base_d, base_th),
              (saddle_c[0], saddle_c[1], base_th/2),
              mat="dark", name=f"sd{si}_base")

        # 2c. 腹板：连接托板两端到底板（两侧各一块）
        web_th = 0.025
        web_h = tank_c[2] - base_th - 0.02
        for side in (-1, 1):
            ty = tank_r * math.sin(math.radians(side * saddle_arc_deg/2))
            k.box((base_w, web_th, web_h),
                  (saddle_c[0], saddle_c[1] + side * ty * 0.5, base_th + web_h/2 + 0.01),
                  rot=(0, 0, 0), mat="dark", name=f"sd{si}_web{side}")

        # 2d. 加强筋：底板上沿轴向的肋板
        for i in range(3):
            rx = saddle_c[0] - base_w/2 + base_w * (i + 0.5) / 3
            k.box((0.04, base_d * 0.85, 0.06),
                  (rx, saddle_c[1], base_th + 0.03),
                  mat="dark", name=f"sd{si}_rib{i}")

        # 2e. 地脚螺栓孔座（底板四角）
        for dx in (-1, 1):
            for dy in (-1, 1):
                k.cyl(0.025, 0.08,
                      (saddle_c[0] + dx * base_w * 0.35,
                       saddle_c[1] + dy * base_d * 0.35,
                       base_th + 0.04),
                      mat="steel", name=f"sd{si}_bolt{dx}{dy}", verts=8)

    # === 3. 顶部人孔 + 法兰 ===
    mh_z = tank_c[2] + tank_r * 0.95
    k.cyl(0.15, 0.06, (tank_c[0], tank_c[1], mh_z),
          mat="steel", name="manhole", verts=28)
    k.torus(0.17, 0.02, (tank_c[0], tank_c[1], mh_z + 0.03),
            mat="steel", name="manhole_rim", major=28, minor=8)
    k.bolts(16, 0.185, 0.014, 0.04, (tank_c[0], tank_c[1], mh_z + 0.05),
            axis=(0, 0, 1), mat="steel", name="manhole_b_b")

    # === 4. 顶部接管（中心）===
    k.nozzle(0.07,
             [(tank_c[0], tank_c[1], mh_z + 0.08),
              (tank_c[0], tank_c[1], mh_z + 0.35)],
             mat="body", name="top_nozzle")

    # === 5. 侧向液位计接管（两个：高/低）===
    for frac, name in [(0.7, "high"), (0.3, "low")]:
        z = tank_c[2] + (tank_r - 0.02) * (frac * 2 - 1)  # 从底部向上
        k.nozzle(0.04,
                 [(tank_c[0] + tank_L/2 * 0.6, tank_c[1] + tank_r, z),
                  (tank_c[0] + tank_L/2 * 0.6, tank_c[1] + tank_r + 0.15, z),
                  (tank_c[0] + tank_L/2 * 0.6 + 0.1, tank_c[1] + tank_r + 0.15, z + 0.1)],
                 mat="body", name=f"level_{name}")

    # === 6. 端部封头上的接管（左右各一个）===
    for sx, name in [(-tank_L/2, "left"), (tank_L/2, "right")]:
        ax = 1 if sx > 0 else -1
        k.nozzle(0.06,
                 [(sx, 0, tank_c[2]),
                  (sx + ax * 0.12, 0, tank_c[2]),
                  (sx + ax * 0.12, 0, tank_c[2] + 0.15)],
                 mat="body", name=f"end_nozzle_{name}")

    return k



def horizontal_tank_top_nozzle():
    """卧式储罐·顶部接管：鞍座 + 顶部三个不同高度的接管法兰。"""
    k = Kit("卧式储罐·顶部接管")
    lib.tank_horizontal(k, (0, 0, 0.5), r=0.5, L=1.8, axis=(1, 0, 0),
                        mat="shell", name="tank", saddles=True, manhole=False)
    # 三个顶部接管，不同高度
    k.nozzle(0.08, [(0.5, 0, 0.98), (0.5, 0, 1.18)], mat="body", name="noz_a")
    k.nozzle(0.07, [(0.0, 0, 1.0), (0.0, 0, 1.26)], mat="body", name="noz_b")
    k.nozzle(0.06, [(-0.5, 0, 0.96), (-0.5, 0, 1.12)], mat="body", name="noz_c")
    return k


def horizontal_pressure_tank_manhole():
    """卧式压力罐·人孔：罐体 + 侧面大圆人孔盖 + 螺栓圈（_b，不进 SVG）。"""
    k = Kit("卧式压力罐·人孔")
    lib.tank_horizontal(k, (0, 0, 0.5), r=0.55, L=2.0, axis=(1, 0, 0),
                        mat="shell", name="tank", saddles=True, manhole=False)
    # 侧面大圆人孔盖
    k.cyl(0.18, 0.06, (0, 0.55, 0.99), axis=(0, 1, 0), mat="steel",
          name="manhole_cover", verts=32)
    # 螺栓圈（名字带 _b，投影器会丢弃，GLB 保留）
    k.bolts(12, 0.21, 0.014, 0.05, (0, 0.55, 1.02), axis=(0, 1, 0),
            mat="steel", name="mh_bolt_b")
    return k


def horizontal_heat_exchange_tank():
    """卧式换热罐：罐体 + 盘管 + 上下接管。"""
    k = Kit("卧式换热罐")
    lib.tank_horizontal(k, (0, 0, 0.5), r=0.5, L=1.8, axis=(1, 0, 0),
                        mat="shell", name="tank", saddles=True, manhole=False)
    # 盘管：围绕罐体上部的螺旋管（少量大环，避免过多微细零件）
    n_seg = 24
    for i in range(n_seg):
        t = TAU * i / n_seg
        k.cyl(0.03, 0.15, (0.52 * math.cos(t), 0.52 * math.sin(t), 1.05),
              axis=(0, 0, 1), mat="body", name=f"coil{i}", verts=10)
    # 上下接管
    k.nozzle(0.08, [(-0.82, 0, 0.5), (-0.98, 0, 0.5)], mat="body", name="inlet")
    k.nozzle(0.08, [(0.82, 0, 0.5), (0.98, 0, 0.5)], mat="body", name="outlet")
    return k


def horizontal_tank_skid_motor():
    """卧式罐机组·带电机：罐 + 搅拌电机 + 底座撬装。"""
    k = Kit("卧式罐机组·带电机")
    lib.tank_horizontal(k, (0, 0, 0.5), r=0.45, L=1.6, axis=(1, 0, 0),
                        mat="shell", name="tank", saddles=False, manhole=False)
    lib.motor(k, (0, 0.45, 1.1), axis=(0, 0, 1), r=0.15, L=0.35,
              fins=6, mat="body", name="mix_motor")
    lib.skid(k, 2.0, 0.8, z=0.0, th=0.08, mat="dark", name="skid")
    return k


def fermenter():
    """发酵罐：高瘦立式罐 + 顶部搅拌驱动 + 底部进气分布器 + 冷却夹套 + 支腿。"""
    k = Kit("发酵罐")
    lib.tank_vertical(k, (0, 0, 0.3), r=0.35, h=2.0, mat="shell", name="tank",
                      top="ellipse", bottom="ellipse", legs_h=0.0, rail=False)
    # 顶部搅拌驱动
    lib.agitator(k, (0, 0), 2.48, r=0.07, h=0.55, blades=3, name="agit")
    # 底部进气分布器（四根小管向下伸入罐底）
    for i in range(4):
        a = TAU * i / 4
        k.pipe([(0.18 * math.cos(a), 0.18 * math.sin(a), 0.32),
                (0.22 * math.cos(a), 0.22 * math.sin(a), 0.52)],
               0.018, mat="body", name=f"gas_dist{i}")
    # 冷却夹套（环绕罐体的环管）
    for i in range(12):
        t = TAU * i / 12
        k.cyl(0.022, 0.32, (0.38 * math.cos(t), 0.38 * math.sin(t), 0.5 + i * 0.16),
              axis=(0, 0, 1), mat="body", name=f"jacket{i}", verts=8)
    # 支腿
    lib.legs(k, 0.45, 0.28, n=4, z0=0.3, mat="dark", name="leg")
    return k


def vertical_cone_bottom_tank():
    """尖锥底立式罐：罐体下接 60° 尖锥斗 + 底部排料阀。"""
    k = Kit("尖锥底立式罐")
    lib.tank_vertical(k, (0, 0, 0.5), r=0.5, h=1.2, mat="shell", name="tank",
                      top="ellipse", bottom="cone", legs_h=0.25, rail=False)
    # 底部排料阀：锥斗尖端在 z=0.5（bottom="cone" 的局部原点），
    # 旧版把阀放在 0.25，锥尖与阀之间空 0.2m —— 罐是悬空的
    z_tip = 0.50
    k.cyl(0.10, 0.09, (0, 0, z_tip - 0.04), axis=(0, 0, 1), mat="steel",
          name="drain_body", verts=24)
    k.cyl(0.06, 0.20, (0, 0, z_tip - 0.09 - 0.09), axis=(0, 0, 1), mat="steel",
          name="drain_noz", verts=16)
    return k


def stirred_reactor():
    """搅拌反应釜：立式罐 + 顶部搅拌器 + 支腿 + 顶接管（GLB）。"""
    k = Kit("搅拌反应釜")
    lib.tank_vertical(k, (0, 0, 0.3), r=0.5, h=1.4, mat="shell", name="tank",
                      top="ellipse", bottom="ellipse", legs_h=0.25, rail=False)
    lib.agitator(k, (0, 0), 1.95, r=0.09, h=0.75, blades=3, name="agit")
    k.nozzle(0.08, [(0, 0, 1.76), (0, 0, 2.02)], mat="body", name="top_noz")
    return k


# ============================================================
# HEAT
# ============================================================

def u_tube_heat_exchanger():
    """U型管换热器：管壳 + U型管束回弯封头。"""
    k = Kit("U型管换热器")
    k.cyl(0.45, 1.6, (0, 0, 0.55), axis=(1, 0, 0), mat="body", name="shell", verts=40)
    # 两端封头
    for s in (-1, 1):
        p = (s * 0.83, 0, 0.55)
        k.revolve([(0.48, 0.0), (0.35, 0.12), (0.0, 0.18)],
                  c=p, axis=(1, 0, 0), mat="shell", name=f"head{s}")
    # U型管束
    for i in range(8):
        y = -0.28 + i * 0.08
        k.pipe([(0.25, y, 0.75), (0.25, y, 0.35),
                (-0.25, y, 0.35), (-0.25, y, 0.75)],
               0.016, mat="shell", name=f"utube{i}")
    k.nozzle(0.10, [(0.6, 0, 0.55), (0.78, 0, 0.55)], mat="body", name="inlet")
    k.nozzle(0.10, [(-0.6, 0, 0.55), (-0.78, 0, 0.55)], mat="body", name="outlet")
    return k


def portable_cooler():
    """便携式冷却器：小体积 + 提手 + 风扇格栅。"""
    k = Kit("便携式冷却器")
    body_h, body_z0, body_r = 0.35, 0.25, 0.22
    k.cyl(body_r, body_h, (0, 0, body_z0), axis=(0, 0, 1), mat="shell",
          name="body", verts=32)
    # 提手：两侧立柱必须**插进壳体顶面**（体顶 = 0.425），
    # 旧版从 0.52 起，提手整只飘在机器上方 0.1m
    z_top = body_z0 + body_h / 2
    k.pipe([(0, body_r * 0.55, z_top - 0.06), (0, body_r * 0.55, z_top + 0.30),
            (0, -body_r * 0.55, z_top + 0.30),
            (0, -body_r * 0.55, z_top - 0.06)],
           0.018, mat="dark", name="handle")
    # 前面风扇格栅
    k.cyl(0.24, 0.05, (0, 0, 0.04), axis=(0, 0, 1), mat="steel", name="guard", verts=24)
    for i in range(6):
        a = TAU * i / 6
        k.cyl(0.012, 0.44, (0.215 * math.cos(a), 0.215 * math.sin(a), 0.065),
              axis=(0, 0, 1), mat="steel", name=f"guard_spoke{i}", verts=6)
    return k


def cooler():
    """冷却器：通用小管壳。"""
    k = Kit("冷却器")
    lib.heat_exchanger(k, (0, 0, 0.45), r=0.22, L=0.75, axis=(1, 0, 0),
                       name="cooler", nozzles=2, heads=True)
    return k


def horizontal_flameless_thermal_oxidizer():
    """卧式无焰热氧化器（RTO）：卧式炉膛筒体（两端法兰端盖）→ 两个落地鞍座托住筒体 →
    燃烧室燃烧器（燃烧筒 + 喷口插进端盖）→ 筒顶蓄热陶瓷床两组（方箱 + 检修门）→
    进气/排气管（带法兰，管子插进筒壁）→ 进出口各一只切换蝶阀（阀体 + 阀杆 + 执行器）→
    助燃风机（落地蜗壳 + 进风口 + 底座）+ 风管接到燃烧器 → 烟囱（竖直圆筒 + 防雨帽 + 取样口）。全部落地、无悬空。"""
    k = Kit("卧式无焰热氧化器")

    R, L, zc = 0.40, 2.00, 0.58

    # === 1. 炉膛筒体 + 两端法兰端盖 ===
    k.cyl(R, L, (0, 0, zc), axis=(1, 0, 0), mat="body", name="furnace", verts=36)
    for s in (-1, 1):
        k.cyl(R * 1.06, 0.10, (s * (L / 2 + 0.03), 0, zc), axis=(1, 0, 0),
              mat="steel", name=f"endcap{'-' if s < 0 else '+'}", verts=32)

    # === 2. 两个落地鞍座（腹板插进筒体下缘 + 底板压地）===
    for sx in (-0.62, 0.62):
        tag = "-" if sx < 0 else "+"
        k.box((0.10, 0.68, 0.30), (sx, 0, 0.15), mat="dark", name=f"saddleweb{tag}")
        k.box((0.30, 0.86, 0.07), (sx, 0, 0.035), mat="dark", name=f"saddlebase{tag}")

    # === 3. 燃烧器（左端：燃烧筒 + 喷口，插进端盖）===
    k.cyl(0.13, 0.34, (-(L / 2 + 0.17), 0, zc), axis=(1, 0, 0), mat="dark",
          name="burner", verts=24)
    k.cyl(0.09, 0.14, (-(L / 2 + 0.40), 0, zc), axis=(1, 0, 0), mat="steel",
          name="burner_noz", verts=18)

    # === 4. 蓄热陶瓷床（筒顶两组方箱 + 检修门）===
    bed_z0 = zc + R - 0.06
    for i, sx in enumerate((-0.55, 0.55)):
        k.box((0.52, 0.44, 0.46), (sx, 0, bed_z0 + 0.23), mat="shell",
              name=f"bed{i}")
        k.box((0.34, 0.05, 0.30), (sx, -0.235, bed_z0 + 0.26), mat="steel",
              name=f"bed_door{i}")

    # === 5. 进气管（+Y 侧，管子插进筒壁，端部法兰）===
    k.pipe([(-0.30, R - 0.03, zc), (-0.30, 0.88, zc)], 0.11, mat="body",
           name="inlet_pipe")
    k.flange(0.15, (-0.30, 0.88, zc), axis=(0, 1, 0), mat="steel",
             name="inlet_fl", n_bolts=6)

    # === 6. 排气管（-Y 侧，管子插进筒壁，端部法兰）===
    k.pipe([(0.30, -(R - 0.03), zc), (0.30, -0.88, zc)], 0.11, mat="body",
           name="outlet_pipe")
    k.flange(0.15, (0.30, -0.88, zc), axis=(0, -1, 0), mat="steel",
             name="outlet_fl", n_bolts=6)

    # === 7. 切换阀组（进/出口各一只蝶阀：阀体 + 两侧法兰 + 阀杆 + 执行器）===
    for i, (vx, sy) in enumerate(((-0.30, 1), (0.30, -1))):
        vy = sy * 0.66
        k.cyl(0.17, 0.16, (vx, vy, zc), axis=(0, 1, 0), mat="body",
              name=f"sw_valve{i}", verts=28)
        for s2 in (-1, 1):
            k.flange(0.20, (vx, vy + s2 * 0.09, zc), axis=(0, 1, 0), thick=0.04,
                     mat="steel", name=f"sw_fl{i}{s2}", n_bolts=4)
        k.cyl(0.035, 0.24, (vx, vy, zc + 0.16), axis=(0, 0, 1), mat="steel",
              name=f"sw_stem{i}", verts=12)
        lib.actuator(k, (vx, vy, zc + 0.26), r=0.10, h=0.22, name=f"sw_act{i}")

    # === 8. 助燃风机（落地蜗壳 + 进风口 + 底座）+ 风管到燃烧器 ===
    fx, fz = -1.78, 0.31
    k.cyl(0.22, 0.22, (fx, 0, fz), axis=(0, 1, 0), mat="body", name="fan_scroll",
          verts=28)
    k.cyl(0.12, 0.12, (fx, 0.16, fz), axis=(0, 1, 0), mat="shell", name="fan_in",
          verts=20)
    k.box((0.30, 0.34, 0.10), (fx, 0, 0.05), mat="dark", name="fan_base")
    k.pipe([(fx + 0.14, 0, fz + 0.10), (fx + 0.14, 0, fz + 0.26),
            (-(L / 2 + 0.40), 0, zc)], 0.07, mat="body", name="air_duct")

    # === 9. 烟囱（顶部竖直圆筒 + 防雨帽 + 取样口）===
    chx, ch_h = 0.88, 0.72
    ch_z0 = zc + R - 0.05
    k.cyl(0.10, ch_h, (chx, 0, ch_z0 + ch_h / 2), axis=(0, 0, 1),
          mat="dark", name="chimney", verts=20)
    k.cyl(0.13, 0.07, (chx, 0, ch_z0 + ch_h + 0.02), axis=(0, 0, 1),
          mat="steel", name="chimney_cap", verts=20)
    k.cyl(0.035, 0.10, (chx, 0.08, ch_z0 + ch_h * 0.55), axis=(0, 1, 0),
          mat="steel", name="sample_port", verts=12)
    k.flange(0.06, (chx, 0.13, ch_z0 + ch_h * 0.55), axis=(0, 1, 0),
             mat="steel", name="sample_fl", n_bolts=4)

    return k


def horizontal_steam_generator():
    """卧式蒸汽发生器：卧式锅筒（两端椭圆封头）→ 两个落地鞍座（腹板 + 底板）→
    顶部汽包（立筒 + 椭圆封头 + 主汽阀接管法兰）+ 两根上升管 → 后烟箱/回燃室（管板 + 可见烟管束 + 排烟口）→
    前端燃烧器（燃烧筒 + 喷口 + 燃气阀组 + 助燃风机 + 风管）→ 锅筒顶部安全阀（阀体 + 弹簧罩 + 排放管）→
    汽包侧装水位计（上下取压管 + 玻璃管 + 两只小阀）→ 底部排污（接管 + 阀 + 法兰）→
    给水泵 + 给水管 + 止回阀接管。全部落地、无悬空。"""
    k = Kit("卧式蒸汽发生器")

    R, L, zc = 0.38, 1.90, 0.60

    # === 1. 锅筒壳体 + 两端椭圆封头 ===
    k.cyl(R, L, (0, 0, zc), axis=(1, 0, 0), mat="body", name="shell", verts=36)
    for s in (-1, 1):
        tag = "-" if s < 0 else "+"
        k.revolve([(R * 0.99, 0.0), (R * 0.72, 0.15), (0.0, 0.28)],
                  c=(s * L / 2, 0, zc), axis=(s, 0, 0), mat="body",
                  name=f"shell_head{tag}")

    # === 2. 两个落地鞍座 ===
    for sx in (-0.62, 0.62):
        tag = "-" if sx < 0 else "+"
        k.box((0.10, 0.66, 0.30), (sx, 0, 0.15), mat="dark", name=f"saddleweb{tag}")
        k.box((0.30, 0.84, 0.07), (sx, 0, 0.035), mat="dark", name=f"saddlebase{tag}")

    # === 3. 顶部汽包（立筒 + 椭圆封头 + 主汽阀接管）===
    dr_r, dr_h = 0.20, 0.50
    dr_z0 = zc + R + 0.10
    k.cyl(dr_r, dr_h, (0, 0, dr_z0 + dr_h / 2), axis=(0, 0, 1), mat="shell",
          name="steam_drum", verts=28)
    k.revolve([(dr_r, 0.0), (dr_r * 0.74, 0.08), (0.0, 0.13)],
              c=(0, 0, dr_z0 + dr_h - 0.01), axis=(0, 0, 1), mat="shell",
              name="drum_head")
    k.pipe([(0, 0, dr_z0 + dr_h + 0.11), (0, 0, dr_z0 + dr_h + 0.32)], 0.055,
           mat="body", name="steam_out")
    k.flange(0.095, (0, 0, dr_z0 + dr_h + 0.32), axis=(0, 0, 1), mat="steel",
             name="steam_out_fl", n_bolts=6)

    # === 4. 两根上升管（锅筒顶 ↔ 汽包底）===
    for i, sx in enumerate((-0.13, 0.13)):
        k.pipe([(sx, 0, zc + R - 0.06), (sx, 0, dr_z0 + 0.05)], 0.05,
               mat="body", name=f"riser{i}")

    # === 5. 后烟箱 / 回燃室（管板 + 可见烟管束 + 烟箱 + 排烟口）===
    tp_x = L / 2 + 0.02
    k.cyl(R * 1.02, 0.06, (tp_x, 0, zc), axis=(1, 0, 0), mat="steel",
          name="tube_plate", verts=32)
    for i in range(10):
        a = TAU * i / 10
        k.cyl(0.022, 0.20, (tp_x + 0.09, 0.27 * math.cos(a),
                            zc + 0.27 * math.sin(a)),
              axis=(1, 0, 0), mat="steel", name=f"smoke_tube{i}", verts=8)
    bx_x = tp_x + 0.19
    k.cyl(R * 0.86, 0.18, (bx_x, 0, zc), axis=(1, 0, 0), mat="shell",
          name="smoke_box", verts=28)
    k.cyl(0.09, 0.34, (bx_x, 0, zc + 0.30), axis=(0, 0, 1), mat="dark",
          name="flue", verts=16)
    k.flange(0.12, (bx_x, 0, zc + 0.44), axis=(0, 0, 1), mat="steel",
             name="flue_fl", n_bolts=6)

    # === 6. 前端燃烧器（燃烧筒 + 喷口 + 燃气阀组 + 助燃风机 + 风管）===
    k.cyl(0.12, 0.30, (-(L / 2 + 0.30), 0, zc), axis=(1, 0, 0), mat="dark",
          name="burner", verts=24)
    k.cyl(0.08, 0.12, (-(L / 2 + 0.50), 0, zc), axis=(1, 0, 0), mat="steel",
          name="burner_noz", verts=18)
    # 燃气阀组：支管从燃烧器底部引出，带一只燃气阀
    k.pipe([(-(L / 2 + 0.24), 0, zc - 0.06), (-(L / 2 + 0.24), 0, 0.30),
            (-(L / 2 + 0.24), 0.34, 0.30)], 0.032, mat="body", name="gas_pipe")
    k.cyl(0.06, 0.12, (-(L / 2 + 0.24), 0.22, 0.30), axis=(0, 1, 0),
          mat="body", name="gas_valve", verts=18)
    k.cyl(0.02, 0.09, (-(L / 2 + 0.24), 0.22, 0.36), axis=(0, 0, 1),
          mat="steel", name="gas_stem", verts=10)
    k.torus(0.05, 0.012, (-(L / 2 + 0.24), 0.22, 0.41), axis=(0, 0, 1),
            mat="dark", name="gas_wheel", major=16, minor=6)
    # 助燃风机（落地蜗壳 + 进风口 + 底座）+ 风管
    fx, fz = -1.85, 0.31
    k.cyl(0.20, 0.20, (fx, 0, fz), axis=(0, 1, 0), mat="body", name="fan_scroll",
          verts=26)
    k.cyl(0.11, 0.12, (fx, 0.15, fz), axis=(0, 1, 0), mat="shell", name="fan_in",
          verts=20)
    k.box((0.28, 0.32, 0.10), (fx, 0, 0.05), mat="dark", name="fan_base")
    k.pipe([(fx + 0.13, 0, fz + 0.09), (fx + 0.13, 0, fz + 0.24),
            (-(L / 2 + 0.50), 0, zc)], 0.065, mat="body", name="air_duct")

    # === 7. 顶部安全阀（阀体 + 弹簧罩 + 侧向排放管）===
    k.cyl(0.06, 0.12, (-0.45, 0, zc + R - 0.02), axis=(0, 0, 1), mat="body",
          name="safety_body", verts=20)
    k.revolve([(0.06, 0.0), (0.05, 0.12), (0.0, 0.20)],
              c=(-0.45, 0, zc + R + 0.04), axis=(0, 0, 1), mat="steel",
              name="safety_bonnet")
    k.pipe([(-0.45, 0, zc + R + 0.20), (-0.45, 0.22, zc + R + 0.20)], 0.03,
           mat="steel", name="safety_out")

    # === 8. 汽包侧装水位计（上下取压管 + 玻璃管 + 两只小阀）===
    for i, gz in enumerate((dr_z0 + 0.10, dr_z0 + 0.38)):
        k.pipe([(0, dr_r - 0.03, gz), (0, 0.36, gz)], 0.026, mat="body",
               name=f"lg_stub{i}")
        k.cyl(0.042, 0.09, (0, 0.27, gz), axis=(0, 1, 0), mat="body",
              name=f"lg_valve{i}", verts=16)
        k.torus(0.038, 0.010, (0, 0.27, gz + 0.055), axis=(0, 0, 1),
                mat="dark", name=f"lg_wheel{i}", major=14, minor=6)
    k.cyl(0.018, 0.36, (0, 0.355, dr_z0 + 0.24), axis=(0, 0, 1), mat="glass",
          name="lg_glass", verts=12)

    # === 9. 底部排污（接管 + 阀 + 法兰）===
    k.pipe([(0.32, 0, zc - R + 0.06), (0.32, 0, 0.16), (0.32, 0.36, 0.16)],
           0.045, mat="body", name="blowdown")
    k.cyl(0.06, 0.12, (0.32, 0.22, 0.16), axis=(0, 1, 0), mat="body",
          name="bd_body", verts=18)
    k.cyl(0.02, 0.10, (0.32, 0.22, 0.23), axis=(0, 0, 1), mat="steel",
          name="bd_stem", verts=10)
    k.torus(0.05, 0.012, (0.32, 0.22, 0.28), axis=(0, 0, 1), mat="dark",
            name="bd_wheel", major=16, minor=6)
    k.flange(0.075, (0.32, 0.36, 0.16), axis=(0, 1, 0), mat="steel",
             name="bd_fl", n_bolts=4)

    # === 10. 给水泵 + 给水管 + 止回阀 ===
    px, py, pz = 0.34, -0.74, 0.30
    k.cyl(0.15, 0.14, (px, py, pz), axis=(1, 0, 0), mat="body", name="fw_pump",
          verts=28)
    k.cyl(0.06, 0.12, (px + 0.14, py, pz), axis=(1, 0, 0), mat="steel",
          name="fw_suct", verts=18)
    k.cyl(0.16, 0.10, (px - 0.12, py, pz), axis=(1, 0, 0), mat="dark",
          name="fw_motor", verts=24)
    k.box((0.28, 0.26, 0.15), (px, py, 0.075), mat="dark", name="fw_ped")
    k.pipe([(px + 0.08, py, pz + 0.11), (px + 0.08, py, pz + 0.22),
            (px + 0.08, -0.25, pz + 0.22)], 0.045, mat="body", name="fw_pipe")
    # 止回阀（横管上）
    k.cyl(0.062, 0.14, (px + 0.08, -0.46, pz + 0.22), axis=(0, 1, 0),
          mat="body", name="cv_body", verts=20)
    for s2 in (-1, 1):
        k.flange(0.08, (px + 0.08, -0.46 + s2 * 0.08, pz + 0.22),
                 axis=(0, 1, 0), thick=0.03, mat="steel",
                 name=f"cv_fl{s2}", n_bolts=4)
    k.cyl(0.045, 0.06, (px + 0.08, -0.46, pz + 0.28), axis=(0, 0, 1),
          mat="steel", name="cv_cap", verts=16)

    return k


def horizontal_shell_tube_exchanger():
    """卧式管壳换热器。"""
    k = Kit("卧式管壳换热器")
    lib.heat_exchanger(k, (0, 0, 0.55), r=0.30, L=1.4, axis=(1, 0, 0),
                       name="hx", nozzles=4, heads=True)
    return k


def horizontal_tank_cooler():
    """卧式罐式冷却器：卧式罐 + 顶部风机。"""
    k = Kit("卧式罐式冷却器")
    lib.tank_horizontal(k, (0, 0, 0.5), r=0.45, L=1.6, axis=(1, 0, 0),
                        mat="shell", name="tank", saddles=True, manhole=False)
    # 顶部风机：筒体底端埋进罐壁（罐顶 z = 0.5 + r = 0.95），旧版从 1.155 起 → 悬空
    fan_L = 0.26
    fan_z0 = 0.5 + 0.45 - 0.05
    lib.fan_axial(k, (0, 0, fan_z0 + fan_L / 2), r=0.25, L=fan_L,
                  axis=(0, 0, 1), name="top_fan", blades=7)
    return k


def hyperbolic_cooling_tower():
    """双曲线冷却塔。"""
    k = Kit("双曲线冷却塔")
    lib.cooling_tower(k, (0, 0, 0.0), r_bottom=0.75, r_waist=0.52, h=1.6,
                      name="tower")
    return k


def cooling_tower():
    """冷却塔（GLB）：双曲线塔身 + 顶部风机。"""
    k = Kit("冷却塔")
    h = 1.5
    lib.cooling_tower(k, (0, 0, 0.0), r_bottom=0.70, r_waist=0.50, h=h,
                      name="tower")
    # 顶部风机：风筒压在塔顶（塔身顶 z = h），叶轮在筒内。
    #
    # 风筒必须是 tube（中空筒），不能是 k.cyl 实心盘 —— 实心盘会把 6 片叶片整个
    # 埋进实体，从任何角度都看不见，塔顶就只剩一根带螺栓的圆柱，读不出「机械
    # 通风冷却塔」。这与离心风机蜗壳是同一个坑（见 lib.fan_centrifugal 的注释）。
    z_top = h
    hh = 0.22                                   # 风筒高
    k.tube(0.45, 0.40, hh, (0, 0, z_top + hh / 2 - 0.02), axis=(0, 0, 1),
           mat="body", name="fan_housing", verts=40)
    z_blade = z_top + 0.15
    r_tip = 0.40                                # 叶尖贴风筒内壁
    k.cyl(0.075, hh, (0, 0, z_top + hh / 2 - 0.02), axis=(0, 0, 1), mat="dark",
          name="fan_hub", verts=20)
    for i in range(6):
        a = TAU * i / 6
        r_mid = (0.075 + r_tip) / 2
        k.box((r_tip - 0.075, 0.075, 0.035),
              (r_mid * math.cos(a), r_mid * math.sin(a), z_blade),
              rot=(0, 0, a), mat="steel", name=f"fan_blade{i}")
    return k
