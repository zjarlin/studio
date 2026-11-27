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
    """储罐控制柜机组：卧式罐 + 控制柜 + 撬装底座。"""
    k = Kit("储罐控制柜机组")
    lib.tank_horizontal(k, (0, 0, 0.5), r=0.45, L=1.6, axis=(1, 0, 0),
                        mat="shell", name="tank", saddles=False, manhole=False)
    lib.skid(k, 2.2, 0.9, z=0.0, th=0.08, mat="dark", name="skid")
    lib.cabinet(k, (1.15, 0.55, 0.45), w=0.62, d=0.42, h=1.15, name="cab")
    return k


def horizontal_tank_saddle():
    """卧式储罐·鞍座：两个梯形鞍座支起罐体。"""
    k = Kit("卧式储罐·鞍座")
    lib.tank_horizontal(k, (0, 0, 0.5), r=0.5, L=1.8, axis=(1, 0, 0),
                        mat="shell", name="tank", saddles=True, manhole=False)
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
    """卧式无焰热氧化器：长卧式炉膛 + 燃烧器 + 烟囱。"""
    k = Kit("卧式无焰热氧化器")
    k.cyl(0.40, 2.2, (0, 0, 0.55), axis=(1, 0, 0), mat="body", name="furnace", verts=40)
    # 燃烧器（左端）
    k.cyl(0.12, 0.30, (-1.25, 0, 0.55), axis=(1, 0, 0), mat="dark", name="burner", verts=20)
    k.cyl(0.08, 0.15, (-1.40, 0, 0.55), axis=(1, 0, 0), mat="steel",
          name="burner_noz", verts=16)
    # 烟囱（右端顶部）：底端埋进炉膛外壁（炉顶 z=0.95），顶端接雨帽
    ch_h = 0.60
    ch_z0 = 0.55 + 0.40 - 0.06          # 0.89，插入炉膛 60mm
    k.cyl(0.10, ch_h, (1.10, 0, ch_z0 + ch_h / 2), axis=(0, 0, 1),
          mat="dark", name="chimney", verts=20)
    k.cyl(0.13, 0.08, (1.10, 0, ch_z0 + ch_h + 0.02), axis=(0, 0, 1),
          mat="steel", name="chimney_cap", verts=20)
    return k


def horizontal_steam_generator():
    """卧式蒸汽发生器：长卧式筒 + 蒸汽包（顶部小筒） + 燃烧器。"""
    k = Kit("卧式蒸汽发生器")
    k.cyl(0.38, 2.0, (0, 0, 0.55), axis=(1, 0, 0), mat="body", name="shell", verts=40)
    # 蒸汽包（顶部小筒）：底端插进壳体（壳顶 z=0.93），顶端压椭圆封头
    dr_h = 0.55
    dr_z0 = 0.55 + 0.38 - 0.05
    k.cyl(0.20, dr_h, (0, 0, dr_z0 + dr_h / 2), axis=(0, 0, 1), mat="shell",
          name="steam_drum", verts=32)
    k.revolve([(0.20, 0.0), (0.15, 0.08), (0.0, 0.13)],
              c=(0, 0, dr_z0 + dr_h - 0.01), axis=(0, 0, 1), mat="shell",
              name="drum_head")
    # 燃烧器（左端）
    k.cyl(0.10, 0.28, (-1.15, 0, 0.55), axis=(1, 0, 0), mat="dark",
          name="burner", verts=18)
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
    # 顶部风机：机座压在塔顶（塔身顶 z = h），叶片在机座里
    z_top = h
    k.cyl(0.45, 0.12, (0, 0, z_top + 0.04), axis=(0, 0, 1), mat="dark",
          name="fan_housing", verts=32)
    for i in range(6):
        a = TAU * i / 6
        k.box((0.05, 0.30, 0.03),
              (0.30 * math.cos(a), 0.30 * math.sin(a), z_top + 0.04),
              rot=(0, 0, a), mat="steel", name=f"fan_blade{i}")
    return k
