"""仪表批：流量/压力/液位仪表，3 个 GLB。"""
from kit import Kit
import lib
import math

MODELS = [
    {"id": "meter__flow-controller", "name": "流量控制器",
     "glb": None, "svg": "svg/meter/流量控制器.svg", "build": "flow_controller"},
    {"id": "meter__flow-totalizer", "name": "流量积算器",
     "glb": None, "svg": "svg/meter/流量积算器.svg", "build": "flow_totalizer"},
    {"id": "meter__flowmeter-2", "name": "流量计-2",
     "glb": None, "svg": "svg/meter/流量计-2.svg", "build": "flowmeter_2"},
    {"id": "meter__flowmeter", "name": "流量计",
     "glb": None, "svg": "svg/meter/流量计.svg", "build": "flowmeter_plain"},
    {"id": "meter__pressure-gauge", "name": "测压力器",
     "glb": None, "svg": "svg/meter/测压力器.svg", "build": "pressure_gauge"},
    {"id": "meter__level-bar-0", "name": "液位条-0%",
     "glb": None, "svg": "svg/meter/液位条-0%.svg", "build": "level_bar_0"},
    {"id": "meter__electromagnetic-flowmeter", "name": "电磁流量计",
     "glb": "glb/meter/electromagnetic-flowmeter.glb",
     "svg": "svg/meter/electromagnetic-flowmeter.svg", "build": "electromagnetic_flowmeter"},
    {"id": "meter__pressure-transmitter", "name": "压力变送器",
     "glb": "glb/meter/pressure-transmitter.glb",
     "svg": "svg/meter/pressure-transmitter.svg", "build": "pressure_transmitter"},
    {"id": "motor__stainless-gear-reducer", "name": "不锈钢减速机",
     "glb": None, "svg": "svg/motor/不锈钢减速机.svg", "build": "stainless_gear_reducer"},
    {"id": "motor__double-shaft-motor", "name": "双出轴电机",
     "glb": None, "svg": "svg/motor/双出轴电机.svg", "build": "double_shaft_motor"},
    {"id": "motor__engine-drive-unit", "name": "发动机驱动机组",
     "glb": None, "svg": "svg/motor/发动机驱动机组.svg", "build": "engine_drive_unit"},
    {"id": "motor__cylindrical-horizontal-motor", "name": "圆筒卧式电机",
     "glb": None, "svg": "svg/motor/圆筒卧式电机.svg", "build": "cylindrical_horizontal_motor"},
    {"id": "motor__high-power-finned-motor", "name": "大功率散热筋电机",
     "glb": None, "svg": "svg/motor/大功率散热筋电机.svg", "build": "high_power_finned_motor"},
    {"id": "motor__tie-rod-dc-motor", "name": "拉杆式直流电机",
     "glb": None, "svg": "svg/motor/拉杆式直流电机.svg", "build": "tie_rod_dc_motor"},
    {"id": "motor__terminal-box-horizontal-motor", "name": "接线盒卧式电机",
     "glb": None, "svg": "svg/motor/接线盒卧式电机.svg", "build": "terminal_box_horizontal_motor"},
    {"id": "motor__finned-variable-speed-motor", "name": "散热片调速电机",
     "glb": None, "svg": "svg/motor/散热片调速电机.svg",      "svg": "svg/motor/散热片调速电机.svg", "build": "finned_variable_speed_motor"},
    {"id": "motor__three-phase-motor", "name": "三相异步电机",
     "glb": "glb/motor/three-phase-motor.glb",
     "svg": "svg/motor/three-phase-motor.svg", "build": "three_phase_motor"},
    {"id": "fan__horizontal-centrifugal-fan", "name": "卧式离心风机",
     "glb": None, "svg": "svg/fan/卧式离心风机.svg", "build": "horizontal_centrifugal_fan"},
    {"id": "fan__twin-axial-fan", "name": "双联轴流风机",
     "glb": None, "svg": "svg/fan/双联轴流风机.svg", "build": "twin_axial_fan"},
    {"id": "fan__multiblade-centrifugal-fan", "name": "多叶离心风机",
     "glb": None, "svg": "svg/fan/多叶离心风机.svg", "build": "multiblade_centrifugal_fan"},
    {"id": "fan__centrifugal-blower", "name": "离心鼓风机",
     "glb": None, "svg": "svg/fan/离心鼓风机.svg", "build": "centrifugal_blower"},
    {"id": "fan__vertical-fan-inspection-window", "name": "立式风机-检视窗",
     "glb": None, "svg": "svg/fan/立式风机-检视窗.svg", "build": "vertical_fan_inspection_window"},
    {"id": "fan__axial-fan", "name": "轴流风机",
     "glb": None, "svg": "svg/fan/轴流风机.svg", "build": "axial_fan"},
    {"id": "fan__centrifugal-fan", "name": "离心风机",
     "glb": "glb/fan/centrifugal-fan.glb",
     "svg": "svg/fan/centrifugal-fan.svg", "build": "centrifugal_fan"},
]


def three_phase_motor():
    """三相异步电机（GLB）：机体 + 散热筋 + 端盖 + 接线盒 + 风扇罩 + 底脚。"""
    k = Kit("三相异步电机")
    lib.motor(k, (0, 0, 0.52), axis=(1, 0, 0), r=0.26, L=0.62, fins=14,
              name="motor")
    # 非驱动端风扇罩（带格栅环）
    k.cyl(0.24, 0.10, (-0.40, 0, 0.52), axis=(1, 0, 0), mat="shell",
          name="fan_cover", verts=28)
    for i in range(3):
        k.torus(0.235 - i * 0.03, 0.008, (-0.455, 0, 0.52), axis=(1, 0, 0),
                mat="steel", name=f"grille{i}", major=24, minor=6)
    # 驱动端轴头 + 键
    k.cyl(0.062, 0.20, (0.40, 0, 0.52), axis=(1, 0, 0), mat="steel",
          name="shaft", verts=18)
    k.box((0.14, 0.03, 0.02), (0.38, 0, 0.575), mat="steel", name="key")
    # 吊环
    k.torus(0.045, 0.012, (0, 0, 0.82), axis=(1, 0, 0), mat="steel",
            name="eye_bolt", major=16, minor=6)
    return k


def horizontal_centrifugal_fan():
    """卧式离心风机：蜗壳轴水平，出口朝侧。"""
    k = Kit("卧式离心风机")
    lib.fan_centrifugal(k, (0, 0, 0.55), r=0.5, th=0.4, axis=(1, 0, 0),
                        name="fan")
    return k


def twin_axial_fan():
    """双联轴流风机：两台轴流风机并排，中间用联箱接通，整组坐在机架上。

    修复三处断开：①两机筒体互不相连（中间 0.16 空档）→ 加联箱；
    ②机身底面 0.26 高于机架顶面 0.16 → 每台各加两块支座；
    ③机架腿只是 4 根横梁、没有腿，整组悬在 z=0.1 之上。
    """
    k = Kit("双联轴流风机")
    base_z = 0.16
    # 实心底板（不是 4 根横梁）：横梁在 y=±0.46，支座在 y=±0.16，
    # 两者永远接不上 —— 这就是旧版机架与风机分成两簇的原因
    lib.plinth(k, 1.90, 0.92, z_top=base_z, mat="dark", name="base")
    L = 0.42
    for s in (-1, 1):
        lib.fan_axial(k, (s * 0.30, 0, 0.56), axis=(1, 0, 0), r=0.30, L=L,
                      name=f"fan{s}")
        # 筒体 → 底板：每台前后各一块鞍座（贴筒体 AABB 底面）
        lib.seat(k, (s * 0.30, 0.15), base_z, 0.56 - 0.30, 0.34, 0.16,
                 name=f"fan{s}_peda")
        lib.seat(k, (s * 0.30, -0.15), base_z, 0.56 - 0.30, 0.34, 0.16,
                 name=f"fan{s}_pedb")
    # 联箱：接通两台风机（内径与筒体同轴，长度跨过中间空档）
    k.cyl(0.26, 0.40, (0, 0, 0.56), axis=(1, 0, 0), mat="shell",
          name="manifold", verts=28)
    return k


def multiblade_centrifugal_fan():
    """多叶离心风机：蜗壳 + 前盖 + 窄多叶叶轮（叶轮在蜗壳内腔里）。

    修复：旧版前盖放在 x=+0.42（蜗壳半厚只有 0.20），盖板整片飘在壳外 0.22，
    叶轮轮毂/叶片也按 x=0 的平面摆，与盖板完全脱开 —— check-parts 报 2 簇。
    现在：盖板贴壳端面（x=+0.21），轮毂沿轴贯穿壳腔，叶片套在轮毂外圈上。
    """
    k = Kit("多叶离心风机")
    th = 0.40                                  # 蜗壳厚度
    k.cyl(0.50, th, (0, 0, 0.50), axis=(1, 0, 0), mat="body", name="volute",
          verts=34)
    # 前盖：贴在蜗壳前端面（x = th/2）上，稍微压进去 10mm
    k.flange(0.62, (th / 2 - 0.01, 0, 0.50), axis=(1, 0, 0), thick=0.045,
             mat="steel", name="cover", n_bolts=10)
    # 轮毂：沿轴贯穿整个壳腔（长度略小于壳厚）
    k.cyl(0.10, th * 0.86, (0, 0, 0.50), axis=(1, 0, 0), mat="dark",
          name="hub", verts=20)
    # 多叶：16 片窄长叶片，根部在轮毂上（0.10）、外缘在蜗壳内壁（0.46）
    r_mid, blade_r, blade_len = 0.30, 0.16, th * 0.80
    for i in range(16):
        a = math.tau * i / 16
        # 叶片厚度沿切向、宽度沿径向、长度沿轴
        k.box((blade_len, 0.035, 2 * blade_r),
              (0, r_mid * math.cos(a), 0.50 + r_mid * math.sin(a)),
              rot=(a, 0, 0), mat="shell", name=f"blade{i}")
    return k


def centrifugal_blower():
    """离心鼓风机：蜗壳 + 出口扩压段 + 出口管。"""
    k = Kit("离心鼓风机")
    th = 0.40
    k.cyl(0.45, th, (0, 0, 0.50), axis=(1, 0, 0), mat="body", name="volute",
          verts=32)
    # 前盖贴壳端面（壳半厚 0.20），旧版 0.38 → 盖板飘出 0.14
    k.flange(0.56, (th / 2 - 0.01, 0, 0.50), axis=(1, 0, 0), thick=0.045,
             mat="steel", name="cover", n_bolts=8)
    # 切向出口：离心机出口在蜗壳外圆的切线方向 —— 这里取正上方。
    # 旧版把扩压箱摆在 x=+0.42 处（蜗壳半厚才 0.20），箱体与壳体之间空 0.22，
    # 出口管又接在箱体另一头，整条出口都是飘着的。
    rim = 0.50 + 0.45 - 0.05          # 蜗壳外圆顶，向下压 50mm 保证相交
    d_h = 0.34
    k.box((0.40, 0.38, d_h), (0, 0, rim + d_h / 2), mat="body", name="diffuser")
    k.cyl(0.155, 0.30, (0, 0, rim + d_h + 0.13), axis=(0, 0, 1), mat="body",
          name="outlet", verts=20)
    k.flange(0.22, (0, 0, rim + d_h + 0.28), axis=(0, 0, 1), thick=0.04,
             mat="steel", name="outlet_fl", n_bolts=8)
    return k


def vertical_fan_inspection_window():
    """立式风机-检视窗：立式筒体 + 侧面圆视窗。"""
    k = Kit("立式风机-检视窗")
    k.cyl(0.36, 1.30, (0, 0, 0.65), axis=(0, 0, 1), mat="body", name="barrel",
          verts=30)
    k.flange(0.44, (0, 0, 1.32), axis=(0, 0, 1), thick=0.05, mat="steel",
             name="top", n_bolts=8)
    k.torus(0.17, 0.02, (0.39, 0, 0.80), axis=(1, 0, 0), mat="steel",
            name="ring", major=20, minor=10)
    k.sphere(0.145, (0.39, 0, 0.80), mat="glass", name="window", segs=16,
             rings=8)
    return k


def axial_fan():
    """轴流风机：lib.fan_axial。"""
    k = Kit("轴流风机")
    lib.fan_axial(k, (0, 0, 0.5), axis=(1, 0, 0), r=0.34, L=0.5, name="afan")
    return k


def centrifugal_fan():
    """离心风机：lib.fan_centrifugal，带 GLB。"""
    k = Kit("离心风机")
    lib.fan_centrifugal(k, (0, 0, 0.55), r=0.55, th=0.42, axis=(1, 0, 0),
                        name="fan")
    return k


# ---------------- 仪表 build（前一轮误删，此处补回） ----------------


def flow_controller():
    """流量控制器：水平测量管（两端法兰）+ 颈管 + 顶部执行器 + 下游调节阀。"""
    k = Kit("流量控制器")
    r = 0.16
    lib.flowmeter(k, (-0.25, 0, 0.42), axis=(1, 0, 0), r=r, L=0.60, name="tube")
    # 颈管：把执行器与测量管连起来
    k.cyl(0.075, 0.34, (-0.25, 0, 0.42 + r * 1.20), mat="body", name="neck",
          verts=20)
    lib.actuator(k, (-0.25, 0, 0.42 + r * 1.34), r=0.16, h=0.34, name="act")
    # 下游调节阀：必须与测量管**串在同一条轴线**上，且管口对接。
    # 测量管中心 x=-0.25、长 0.60 → 右端法兰在 x=+0.05；
    # 旧版把阀放在 0.62（中间空 0.4m），阀盖又浮在阀体上方 0.05，整只阀是散的。
    vc = 0.05 + 0.17                     # 阀体中心：左端口顶住测量管右法兰
    lib.valve_body(k, (vc, 0, 0.42), axis=(1, 0, 0), r=r * 0.95, L=0.34,
                   name="regvalve")
    # 阀盖底面埋进阀体外壁（体外径顶 = 0.42 + 0.152 = 0.572）
    lib.valve_bonnet(k, (vc, 0, 0.572 - 0.03), h=0.26, r=r * 0.42,
                     name="regbonnet")
    return k


def flow_totalizer():
    """流量积算器：水平测量管 + 颈管 + 方形积算仪头（正面 accent 屏）。"""
    k = Kit("流量积算器")
    r = 0.15
    lib.flowmeter(k, (0, 0, 0.36), axis=(1, 0, 0), r=r, L=0.62, name="tube")
    # 颈管
    k.cyl(0.065, 0.26, (0, 0, 0.36 + r * 1.10), mat="steel", name="neck",
          verts=16)
    # 积算仪头：方正盒体 + 前面板屏 + 按键排
    k.box((0.34, 0.22, 0.26), (0, 0, 0.36 + r * 1.10 + 0.20), mat="shell",
          name="head")
    k.box((0.26, 0.02, 0.14), (0, -0.115, 0.36 + r * 1.10 + 0.24),
          mat="accent", name="screen")
    for i in range(3):
        k.box((0.05, 0.02, 0.035),
              (-0.08 + i * 0.08, -0.115, 0.36 + r * 1.10 + 0.10),
              mat="dark", name=f"key{i}")
    return k


def flowmeter_2():
    """流量计-2：夹装式（卡箍无大法兰）+ 更长直管段 + 偏置表头带颈管。"""
    k = Kit("流量计-2")
    r = 0.17
    # 长直管段（明显比法兰式更长）
    k.cyl(r, 1.30, (0, 0, 0.42), axis=(1, 0, 0), mat="body", name="tube",
          verts=32)
    # 两处卡箍（薄环，不是法兰盘）
    for x in (-0.30, 0.30):
        k.tube(r * 1.30, r * 1.06, 0.045, (x, 0, 0.42), axis=(1, 0, 0),
               mat="steel", name="clamp", verts=26)
    # 偏置在 +X 一侧的表头，用颈管连到管壁
    k.cyl(0.055, 0.22, (0.30, 0, 0.42 + r * 1.05), mat="steel", name="neck",
          verts=16)
    k.box((0.30, 0.20, 0.14), (0.30, 0, 0.42 + r * 1.05 + 0.16), mat="shell",
          name="head")
    k.box((0.22, 0.015, 0.09), (0.30, -0.105, 0.42 + r * 1.05 + 0.16),
          mat="accent", name="screen")
    return k


def flowmeter_plain():
    """流量计：标准法兰两侧形式，复用 lib.flowmeter。"""
    k = Kit("流量计")
    lib.flowmeter(k, (0, 0, 0.5), axis=(1, 0, 0), r=0.24, L=0.46, name="fm")
    return k


def pressure_gauge():
    """测压力器：复用 lib.gauge。"""
    k = Kit("测压力器")
    lib.gauge(k, (0, 0, 0.42), r=0.28, axis=(0, 1, 0), name="gauge")
    return k


def level_bar_0():
    """液位条-0%：HMI 图形，细长竖向框 + 内部空 + 顶部刻度线。"""
    k = Kit("液位条-0%")
    k.box((0.10, 1.10, 0.06), (0, 0, 0.55), mat="dark", name="frame")
    k.box((0.085, 0.06, 0.05), (0, 0.545, 0.55), mat="steel", name="tick0")
    for i in range(1, 5):
        k.box((0.085, 0.04, 0.05), (0, 0.545 - i * 0.215, 0.55), mat="steel",
              name=f"tick{i}")
    return k


def electromagnetic_flowmeter():
    """电磁流量计：lib.flowmeter，带 GLB。"""
    k = Kit("电磁流量计")
    lib.flowmeter(k, (0, 0, 0.5), axis=(1, 0, 0), r=0.24, L=0.46, name="fm")
    return k


def pressure_transmitter():
    """压力变送器：lib.transmitter，加两只安装耳以保证面数。"""
    k = Kit("压力变送器")
    lib.transmitter(k, (0, 0, 0.30), name="tx")
    for s in (-1, 1):
        k.box((0.05, 0.14, 0.09), (s * 0.10, 0, 0.22), mat="dark",
              name=f"lug{s}")
    return k


# ---------------- 电机 build（同上，补回） ----------------


def stainless_gear_reducer():
    """减速机：电机 + 方正减速箱 + 输出轴。"""
    k = Kit("不锈钢减速机")
    lib.motor(k, (0, 0, 0.5), axis=(1, 0, 0), r=0.22, L=0.62, name="motor")
    k.box((0.20, 0.26, 0.26), (-0.44, 0, 0.5), mat="body", name="gearbox")
    k.cyl(0.055, 0.30, (-0.66, 0, 0.5), axis=(1, 0, 0), mat="steel",
          name="out_shaft", verts=16)
    return k


def double_shaft_motor():
    """双出轴电机：两端都伸轴。"""
    k = Kit("双出轴电机")
    lib.motor(k, (0, 0, 0.5), axis=(1, 0, 0), r=0.22, L=0.62, name="motor")
    k.cyl(0.06, 0.34, (-0.48, 0, 0.5), axis=(1, 0, 0), mat="steel",
          name="shaft_a", verts=16)
    k.cyl(0.06, 0.34, (0.48, 0, 0.5), axis=(1, 0, 0), mat="steel",
          name="shaft_b", verts=16)
    return k


def engine_drive_unit():
    """发动机驱动机组：电机 + 气缸盖 + 排气管。"""
    k = Kit("发动机驱动机组")
    lib.motor(k, (0, 0, 0.5), axis=(1, 0, 0), r=0.24, L=0.66, name="motor")
    # 气缸盖贴着电机端盖（端盖在 x = -0.33），旧版放 -0.46 → 盖板悬空 0.07
    k.box((0.22, 0.30, 0.30), (-0.40, 0, 0.5), mat="body", name="head")
    # 排气管根部要插进缸盖顶面（缸盖顶 z = 0.5 + 0.15 = 0.65）
    k.pipe([(-0.40, 0, 0.62), (-0.40, 0, 1.00)], 0.05, mat="steel",
           name="exhaust")
    return k


def cylindrical_horizontal_motor():
    """圆筒卧式电机：光滑无筋。"""
    k = Kit("圆筒卧式电机")
    lib.motor(k, (0, 0, 0.5), axis=(1, 0, 0), r=0.22, L=0.62, fins=0,
              name="motor")
    return k


def high_power_finned_motor():
    """大功率散热筋电机：lib.motor(fins=12)。"""
    k = Kit("大功率散热筋电机")
    lib.motor(k, (0, 0, 0.5), axis=(1, 0, 0), r=0.24, L=0.70, fins=12,
              name="motor")
    return k


def tie_rod_dc_motor():
    """拉杆式直流电机：四根贯穿长拉杆（名字含 bolt，不进 SVG）。"""
    k = Kit("拉杆式直流电机")
    lib.motor(k, (0, 0, 0.5), axis=(1, 0, 0), r=0.22, L=0.62, name="motor")
    for dx, dz in ((0.17, 0.17), (0.17, -0.17), (-0.17, 0.17), (-0.17, -0.17)):
        k.cyl(0.014, 0.72, (0, dx, 0.5 + dz), axis=(1, 0, 0), mat="steel",
              name="bolt", verts=8)
    return k


def terminal_box_horizontal_motor():
    """接线盒卧式电机：顶部大接线盒。"""
    k = Kit("接线盒卧式电机")
    lib.motor(k, (0, 0, 0.5), axis=(1, 0, 0), r=0.22, L=0.62, name="motor")
    k.box((0.30, 0.16, 0.16), (0, 0, 0.84), mat="dark", name="tbox")
    return k


def finned_variable_speed_motor():
    """散热片调速电机：薄散热片 + 调速器盒。"""
    k = Kit("散热片调速电机")
    lib.motor(k, (0, 0, 0.5), axis=(1, 0, 0), r=0.22, L=0.62, fins=14,
              name="motor")
    k.box((0.10, 0.14, 0.12), (0, 0, 0.84), mat="dark", name="drive_box")
    return k
