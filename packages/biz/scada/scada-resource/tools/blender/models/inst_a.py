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
    th = 0.40                                  # 蜗壳厚度（轴向）
    R_OUT, WALL = 0.50, 0.06                   # 蜗壳外半径 / 壁厚
    R_IN = R_OUT - WALL                        # 内腔半径
    # 蜗壳必须是**中空筒体**（tube），不是实心圆柱。
    # 这是这一台最要命的坑：旧版写 k.cyl(0.50, th, ...) —— 一根实心圆盘，
    # 叶轮整片埋在实体内部（叶片径向 0.13~0.58 全 < 0.50，轴向也在壳厚内），
    # 从任何角度都看不见，渲出来就是个带螺栓的闷筒，完全读不出「多叶」。
    k.tube(R_OUT, R_IN, th, (0, 0, 0.50), axis=(1, 0, 0), mat="body",
           name="volute", verts=34)
    # 后盖：封住背面，否则从正面进风口能一眼看穿到背景
    k.cyl(R_OUT, 0.03, (-th / 2 + 0.015, 0, 0.50), axis=(1, 0, 0),
          mat="body", name="back", verts=34)
    # 前侧进风口：大口径中空法兰圈（内径贴着内腔），叶轮从正面完整可见
    cp_r, cp_ri = 0.58, R_IN - 0.005
    k.tube(cp_r, cp_ri, 0.05, (th / 2 + 0.015, 0, 0.50), axis=(1, 0, 0),
           mat="steel", name="cover", verts=34)
    k.bolts(12, cp_r * 0.90, 0.028, 0.075, (th / 2 + 0.015, 0, 0.50),
            axis=(1, 0, 0), name="cover_b")
    # 叶轮：多叶离心风机的识别特征是「窄而密、后向倾斜的短叶」——
    # 32 片、径向高度约占内腔半径一半，端面顶到进气法兰背面。
    r_hub, r_tip = 0.065, R_IN - 0.03
    n_blade = 32
    blade_x0, blade_x1 = -th / 2 + 0.05, th / 2 + 0.005
    blade_len = blade_x1 - blade_x0
    k.cyl(r_hub, blade_len, ((blade_x0 + blade_x1) / 2, 0, 0.50),
          axis=(1, 0, 0), mat="dark", name="hub", verts=24)
    r_mid = (r_hub + r_tip) / 2
    w_blade = 0.40 * math.tau * r_mid / n_blade
    for i in range(n_blade):
        a = math.tau * i / n_blade
        k.box((blade_len, w_blade, r_tip - r_hub),
              (0, r_mid * math.cos(a), 0.50 + r_mid * math.sin(a)),
              rot=(-a, math.radians(20), 0), mat="steel", name=f"blade{i}")
    # 切向出口：离心风机的出口在蜗壳外圆的切线方向（这里取正上方）。
    # 旧版没有出口，只剩一个筒子。箱体压进壳壁 0.04 保证不是飘着的。
    rim = R_OUT + 0.50
    k.box((0.34, 0.30, 0.24), (0, 0, rim + 0.08), mat="body", name="outlet_box")
    k.cyl(0.13, 0.26, (0, 0, rim + 0.31), axis=(0, 0, 1), mat="body",
          name="outlet", verts=20)
    k.flange(0.19, (0, 0, rim + 0.45), axis=(0, 0, 1), thick=0.038,
             mat="steel", name="outlet_fl", n_bolts=8)
    return k


def centrifugal_blower():
    """离心鼓风机：蜗壳 + 进气叶轮 + 切向扩压段 + 出口管。

    与另外三台离心机同一处坑：旧版 `k.cyl(0.45, th, ...)` 是实心圆盘，
    叶轮和内腔全被填死，前盖又是中空法兰 —— 从进风口看进去只有壳体的端面，
    读成「闷筒」。现在蜗壳用 tube、补后盖与真实的窄密后向叶轮。
    """
    k = Kit("离心鼓风机")
    th, R_OUT, WALL = 0.40, 0.45, 0.055
    R_IN = R_OUT - WALL
    k.tube(R_OUT, R_IN, th, (0, 0, 0.50), axis=(1, 0, 0), mat="body",
           name="volute", verts=32)
    k.cyl(R_OUT, 0.03, (-th / 2 + 0.015, 0, 0.50), axis=(1, 0, 0), mat="body",
          name="back", verts=32)
    # 进气法兰圈：大口径，叶轮可见（同 fan_centrifugal 的理由）
    cp_r, cp_ri = R_OUT * 0.95, R_IN - 0.005
    k.tube(cp_r, cp_ri, 0.05, (th / 2 + 0.015, 0, 0.50), axis=(1, 0, 0),
           mat="steel", name="cover", verts=32)
    k.bolts(10, cp_r * 0.90, 0.026, 0.072, (th / 2 + 0.015, 0, 0.50),
            axis=(1, 0, 0), name="cover_b")
    # 叶轮：窄而密、后向倾斜
    r_hub, r_tip = R_OUT * 0.13, R_IN - 0.03
    n_blade = 28
    bx0, bx1 = -th / 2 + 0.05, th / 2 + 0.005
    blen = bx1 - bx0
    k.cyl(r_hub, blen, ((bx0 + bx1) / 2, 0, 0.50), axis=(1, 0, 0),
          mat="dark", name="hub", verts=22)
    r_mid = (r_hub + r_tip) / 2
    wb = 0.40 * math.tau * r_mid / n_blade
    for i in range(n_blade):
        a = math.tau * i / n_blade
        k.box((blen, wb, r_tip - r_hub),
              (0, r_mid * math.cos(a), 0.50 + r_mid * math.sin(a)),
              rot=(-a, math.radians(20), 0), mat="steel", name=f"blade{i}")
    # 切向出口：离心机出口在蜗壳外圆的切线方向 —— 这里取正上方。
    # 旧版把扩压箱摆在 x=+0.42 处（蜗壳半厚才 0.20），箱体与壳体之间空 0.22，
    # 出口管又接在箱体另一头，整条出口都是飘着的。
    rim = 0.50 + R_OUT - 0.05          # 蜗壳外圆顶，向下压 50mm 保证相交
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
    """流量计-2：夹装式（非法兰），长直测量管 + 卡箍 + 偏置表头 + 接地环 + 管托。"""
    k = Kit("流量计-2")
    r = 0.18
    # 长直测量管（tube，体现内衬/衬里端面可见）
    k.tube(r, r * 0.82, 1.40, (0, 0, 0.42), axis=(1, 0, 0), mat="body", name="tube", verts=36)
    # 衬里端面可见环（两端）
    for x in (-0.68, 0.68):
        k.tube(r * 1.02, r * 0.80, 0.018, (x, 0, 0.42), axis=(1, 0, 0),
               mat="accent", name="liner_end", verts=24)
    # 两处卡箍（薄环）+ 卡箍上的紧固螺栓
    for x in (-0.60, 0.60):
        k.tube(r * 1.30, r * 1.06, 0.045, (x, 0, 0.42), axis=(1, 0, 0),
               mat="steel", name=f"clamp_{x:+}", verts=26)
        # 卡箍螺栓（4 颗，90° 分布）
        k.bolts(4, r * 1.18, 0.012, 0.07, (x, 0, 0.42), axis=(1, 0, 0),
                name=f"clamp_b_{x:+}")
    # 偏置在 +X 一侧的表头：颈管连到管壁
    neck_x = 0.60
    neck_base_z = 0.42 + r * 1.08
    k.cyl(0.055, 0.22, (neck_x, 0, neck_base_z), mat="steel", name="neck", verts=16)
    # 颈管上的安装法兰/锁紧环
    k.tube(0.11, 0.055, 0.018, (neck_x, 0, neck_base_z + 0.21), axis=(0, 0, 1),
           mat="steel", name="neck_flange", verts=18)
    # 表头壳体
    k.box((0.30, 0.20, 0.14), (neck_x, 0, neck_base_z + 0.25), mat="shell", name="head")
    # 显示屏（accent 色）
    k.box((0.22, 0.015, 0.09), (neck_x, -0.105, neck_base_z + 0.25), mat="accent", name="screen")
    # 4 个面板按键
    for i, (dy, dz) in enumerate([(-0.06, 0.03), (0.0, 0.03), (0.06, 0.03), (0.0, -0.03)]):
        k.box((0.025, 0.025, 0.008), (neck_x + 0.12, dy, neck_base_z + 0.25 + dz),
              mat="dark", name=f"btn{i}")
    # 铭牌凸台
    k.box((0.14, 0.008, 0.04), (neck_x, 0.10, neck_base_z + 0.25), mat="steel", name="nameplate")
    # 接地环（电磁流量计典型特征，套在管壁外）
    k.torus(r * 1.05, 0.008, (0, 0, 0.42), axis=(1, 0, 0), mat="steel", name="ground_ring", major=28, minor=6)
    # 接地线（从接地环到表头壳体）
    k.pipe([(0, r * 1.05, 0.42), (0, r * 1.05, 0.55), (neck_x * 0.6, r * 1.05, 0.55),
            (neck_x * 0.6, 0.05, 0.55), (neck_x, 0.05, neck_base_z + 0.18)], 0.006,
           mat="steel", name="ground_wire")
    # 管道支架：底部滑轨 + 两根立柱管托，把管道托到工作高度
    base_w, base_d, base_h = 1.30, 0.34, 0.06
    k.box((base_w, base_d, base_h), (0, 0, base_h / 2), mat="dark", name="base_plate")
    for x in (-0.42, 0.42):
        # 立柱：从底板上表面一直顶到管道底部
        post_top = 0.42 - r * 0.95
        post_bot = base_h
        post_h = post_top - post_bot
        k.box((0.10, 0.12, post_h), (x, 0, post_bot + post_h / 2),
              mat="dark", name=f"post_{x:+}")
        # 立柱脚板
        k.box((0.20, 0.22, 0.02), (x, 0, base_h + 0.01),
              mat="steel", name=f"post_pad_{x:+}")
        # 管托（半圆鞍座，两侧立板包住管底）
        for s in (-1, 1):
            k.box((0.10, 0.03, r * 0.72),
                  (x, s * (r * 0.80), post_top - r * 0.20),
                  mat="dark", name=f"shoe_s_{x:+}_{s:+}")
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
    """液位条-0%（磁翻板液位计）：测量筒 + 一排翻板 + 上下过程接口 + 排污/放空。

    为什么不是玻璃管：源站这是 HMI 上的「液位条」图元。要用**真实存在的设备**
    来承载这个名字，磁翻板液位计最贴切 —— 它本体就是一竖条翻板（bar），
    而「0%」正好对应「全部翻板都显示空液位」。

    前一版做的是玻璃管液位计，渲出来玻璃（浅色、低金属度）在刻度板前几乎看不见，
    整台读成了一堆立柱。翻板是实体薄板，颜色对比明确，读得出来。
    """
    k = Kit("液位计")
    # ---- 测量筒本体（竖直，上下带封头）----
    ch_r, ch_h = 0.072, 1.02
    z0 = 0.20
    k.cyl(ch_r, ch_h, (0, 0, z0 + ch_h / 2), axis=(0, 0, 1), mat="shell",
          name="chamber", verts=28)
    for tag, zz in (("b", z0), ("t", z0 + ch_h)):
        k.cyl(ch_r * 1.06, 0.030, (0, 0, zz), axis=(0, 0, 1), mat="steel",
              name=f"chamber_cap_{tag}", verts=26)

    # ---- 翻板：沿 Z 排一列，正面可见（0% = 全部显示空液位，统一浅色）----
    n_flap = 12
    f_w, f_h, f_t = 0.115, 0.055, 0.020
    for i in range(n_flap):
        zz = z0 + 0.075 + (ch_h - 0.15) * i / (n_flap - 1)
        # 0% 液位：所有翻板都停在「空」色（shell），与「已到液位」的 accent 区分
        k.box((f_w, f_t, f_h), (0, -ch_r - 0.014, zz), mat="shell",
              name=f"flap{i}")
        # 翻板之间的分隔筋
        if i:
            k.box((f_w * 0.96, f_t * 0.68, 0.008),
                  (0, -ch_r - 0.016, zz - f_h / 2 - 0.004), mat="steel",
                  name=f"flap_sep{i}")

    # ---- 翻板框架：两侧压条 + 上下端档 ----
    for sx_ in (-1, 1):
        k.box((0.016, 0.038, ch_h - 0.10),
              (sx_ * (f_w / 2 + 0.008), -ch_r - 0.012, z0 + ch_h / 2),
              mat="dark", name=f"flap_frame{sx_:+}")
    for tag, zz in (("b", z0 + 0.035), ("t", z0 + ch_h - 0.035)):
        k.box((f_w + 0.045, 0.040, 0.020), (0, -ch_r - 0.012, zz),
              mat="dark", name=f"flap_end_{tag}")

    # ---- 刻度标尺（翻板右侧，0% 在最下）----
    sc_x = f_w / 2 + 0.052
    k.box((0.055, 0.014, ch_h - 0.10), (sc_x, -ch_r - 0.012, z0 + ch_h / 2),
          mat="shell", name="scale_plate")
    for i in range(6):
        pct = i * 20
        zz = z0 + 0.055 + (ch_h - 0.11) * i / 5
        w = 0.046 if i % 5 == 0 else (0.032 if i % 2 == 0 else 0.022)
        k.box((w, 0.008, 0.008), (sc_x - 0.004, -ch_r - 0.021, zz),
              mat="dark", name=f"tick{pct}")

    # ---- 上下过程接口：侧向短管 + 法兰 + 手轮阀 ----
    for tag, zz in (("bot", z0 + 0.10), ("top", z0 + ch_h - 0.10)):
        k.pipe([(ch_r * 0.7, 0, zz), (0.21, 0, zz)], 0.030, mat="body",
               name=f"{tag}_stub")
        k.flange(0.068, (0.21, 0, zz), axis=(1, 0, 0), mat="steel",
                 name=f"{tag}_fl", n_bolts=6)
        # 接口阀阀体 + 阀杆 + 手轮
        k.cyl(0.052, 0.095, (0.125, 0, zz), axis=(1, 0, 0), mat="body",
              name=f"{tag}_vb", verts=20)
        k.cyl(0.013, 0.075, (0.125, 0, zz + 0.070), axis=(0, 0, 1),
              mat="steel", name=f"{tag}_stem", verts=10)
        k.torus(0.048, 0.010, (0.125, 0, zz + 0.118), axis=(0, 0, 1),
                mat="dark", name=f"{tag}_hw", major=18, minor=6)

    # ---- 排污阀（底部侧向）+ 放空堵头（顶部）----
    k.cyl(0.028, 0.075, (0, 0, z0 - 0.038), axis=(0, 0, 1), mat="body",
          name="drain_body", verts=16)
    k.cyl(0.011, 0.055, (0, -0.052, z0 - 0.070), axis=(0, 1, 0), mat="steel",
          name="drain_spout", verts=10)
    k.torus(0.036, 0.009, (0, -0.052, z0 - 0.070), axis=(0, 1, 0), mat="dark",
            name="drain_hw", major=16, minor=6)
    k.cyl(0.024, 0.050, (0, 0, z0 + ch_h + 0.040), axis=(0, 0, 1),
          mat="steel", name="vent_plug", verts=14)

    # ---- 安装支架：把测量筒托到地面（不留悬空）----
    k.box((0.20, 0.16, 0.032), (0, 0.02, 0.016), mat="dark", name="foot_plate")
    k.cyl(0.034, 0.090, (0, 0, 0.075), axis=(0, 0, 1), mat="dark",
          name="foot_post", verts=16)
    # 抱箍（把筒体箍在支架上）
    for zz in (z0 + 0.06, z0 + ch_h - 0.06):
        k.tube(ch_r * 1.16, ch_r * 1.02, 0.026, (0, 0, zz), axis=(0, 0, 1),
               mat="steel", name="clamp", verts=24)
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


def _motor_extras(k, c, r, L, name):
    """给卧式电机补「真机上必然存在、但不改变型号分类特征」的部件。

    只加：非驱动端风扇罩（含同心格栅环）、驱动端轴头+键、双吊环、
    侧面铭牌、接地螺栓。**不加散热筋** —— 散热筋是「大功率散热筋电机 /
    散热片调速电机」的识别特征，给别的电机加上去会把型号标签搞乱。

    存在的理由：这几台原先只有 392~584 个三角面，低于 GLB 600 的下限，
    导出的模型细节太少、在 3D 场景里像个光板圆柱。
    """
    x0, y0, z = c
    # 非驱动端风扇罩 + 一圈格栅（罩体与端盖相贴，不留缝）
    cov_x = x0 - L / 2 - 0.045
    k.cyl(r * 1.02, 0.09, (cov_x, y0, z), axis=(1, 0, 0), mat="shell",
          name=name + "_fcover", verts=28)
    k.torus(r * 0.78, 0.008, (cov_x - 0.030, y0, z), axis=(1, 0, 0),
            mat="steel", name=name + "_fgrille", major=22, minor=6)
    # 驱动端轴头 + 键（轴头压进端盖 0.02）
    k.cyl(r * 0.27, 0.18, (x0 + L / 2 + 0.07, y0, z), axis=(1, 0, 0),
          mat="steel", name=name + "_shaft", verts=18)
    k.box((0.12, 0.028, 0.018), (x0 + L / 2 + 0.10, y0, z + r * 0.16),
          mat="steel", name=name + "_key")
    # 双吊环（避开顶部接线盒，摆在 ±0.24L 处）
    for s in (-1, 1):
        k.torus(0.042, 0.008, (x0 + s * L * 0.24, y0, z + r + 0.02),
                axis=(0, 1, 0), mat="steel", name=f"{name}_eye{s:+}",
                major=16, minor=6)
    # 侧面铭牌 + 底部接地螺栓
    k.box((0.13, 0.006, 0.055), (x0, y0 - r - 0.004, z - r * 0.25),
          mat="steel", name=name + "_plate")
    k.cyl(0.010, 0.026, (x0 + L * 0.18, y0 - r * 0.40, z - r * 0.92),
          axis=(0, 1, 0), mat="steel", name=name + "_gnd", verts=10)
    return k


def stainless_gear_reducer():
    """减速机：电机 + 方正减速箱 + 输出轴。"""
    k = Kit("不锈钢减速机")
    lib.motor(k, (0, 0, 0.5), axis=(1, 0, 0), r=0.22, L=0.62, name="motor")
    _motor_extras(k, (0, 0, 0.5), 0.22, 0.62, "motor")
    # 减速箱压在电机驱动端（箱体左端埋进轴头 0.06，不留缝）
    k.box((0.20, 0.26, 0.26), (-0.44, 0, 0.5), mat="body", name="gearbox")
    k.cyl(0.055, 0.30, (-0.66, 0, 0.5), axis=(1, 0, 0), mat="steel",
          name="out_shaft", verts=16)
    # 输出轴端键 + 减速箱顶部的注油/透气塞 + 油位视镜
    k.box((0.10, 0.026, 0.016), (-0.72, 0, 0.556), mat="steel", name="out_key")
    k.cyl(0.022, 0.045, (-0.44, 0, 0.645), axis=(0, 0, 1), mat="steel",
          name="breather", verts=12)
    k.cyl(0.028, 0.02, (-0.44, -0.135, 0.53), axis=(0, 1, 0), mat="glass",
          name="sight", verts=16)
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
    """圆筒卧式电机：光滑无筋，多段机体 + 底脚 + 接线盒 + 风扇罩 + 吊环。"""
    k = Kit("圆筒卧式电机")
    r = 0.22
    L = 0.62
    # 机体：中间筒 + 两端端盖（直径略小形成台阶）
    k.cyl(r, L, (0, 0, 0.52), axis=(1, 0, 0), mat="body", name="motor_body", verts=36)
    for s in (-1, 1):
        p = (s * L / 2, 0, 0.52)
        k.cyl(r * 0.92, 0.045, p, axis=(1, 0, 0), mat="steel", name=f"end_cap_{s:+}", verts=30)
    # 驱动端轴头 + 键 + 轴端中心孔（+X 端）
    k.cyl(0.062, 0.20, (L / 2 + 0.10, 0, 0.52), axis=(1, 0, 0), mat="steel", name="shaft", verts=18)
    k.box((0.14, 0.03, 0.02), (L / 2 + 0.165, 0, 0.57), mat="steel", name="key")
    # 轴端中心孔（小圆柱，凹进表示中心孔）
    k.cyl(0.018, 0.04, (L / 2 + 0.20, 0, 0.52), axis=(1, 0, 0), mat="dark", name="shaft_center_hole", verts=12)
    # 非驱动端风扇罩（带同心圆环格栅，-X 端）
    cov_x = -L / 2 - 0.05      # 风罩中心
    cov_t = 0.10               # 风罩厚度
    k.cyl(0.24, cov_t, (cov_x, 0, 0.52), axis=(1, 0, 0), mat="shell", name="fan_cover", verts=28)
    face_x = cov_x - cov_t / 2  # 风罩外端面
    for i in range(4):
        R = 0.075 + i * 0.045
        # 格栅环贴在外端面上（半径半径 0.008，中心刚好在外端面，一半嵌入风罩）
        k.torus(R, 0.008, (face_x + 0.006, 0, 0.52), axis=(1, 0, 0), mat="steel",
                name=f"grille{i}", major=24, minor=6)
    # 顶部接线盒（盒体 + 盖板 + 出线口 + 电缆格兰头）
    k.box((0.30, 0.16, 0.16), (0, 0, 0.80), mat="dark", name="tbox_body")
    k.box((0.28, 0.14, 0.012), (0, 0, 0.90), mat="steel", name="tbox_cover")
    k.box((0.05, 0.05, 0.03), (0.145, 0.085, 0.875), mat="steel", name="tbox_outlet")
    k.cyl(0.012, 0.03, (0.145, 0.085, 0.905), axis=(0, 0, 1), mat="steel", name="tbox_gland", verts=12)
    # 吊环（k.torus）两个
    k.torus(0.045, 0.008, (-0.15, 0, 0.72), axis=(0, 1, 0), mat="steel", name="eye1", major=18, minor=6)
    k.torus(0.045, 0.008, (0.15, 0, 0.72), axis=(0, 1, 0), mat="steel", name="eye2", major=18, minor=6)
    # 底脚：两块底板 + 立板，通过 lib.seat(...) 落到基准面
    for s in (-1, 1):
        foot_z = 0.52 - r * 0.92
        k.box((0.16, r * 1.9, 0.08), (s * L * 0.3, 0, foot_z), mat="dark", name=f"foot{s:+}")
        lib.seat(k, (s * L * 0.3, 0), 0.00, foot_z - 0.04, 0.20, r * 1.6,
                 mat="dark", name=f"ped{s:+}")
    # 铭牌（薄板）+ 接地螺栓
    k.box((0.12, 0.005, 0.05), (0, -0.23, 0.60), mat="steel", name="nameplate")
    k.cyl(0.010, 0.025, (0, -0.22, 0.66), axis=(0, 1, 0), mat="steel", name="ground_bolt", verts=10)
    return k

def high_power_finned_motor():
    """大功率散热筋电机：lib.motor(fins=12)。"""
    k = Kit("大功率散热筋电机")
    lib.motor(k, (0, 0, 0.5), axis=(1, 0, 0), r=0.24, L=0.70, fins=12,
              name="motor")
    _motor_extras(k, (0, 0, 0.5), 0.24, 0.70, "motor")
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
    _motor_extras(k, (0, 0, 0.5), 0.22, 0.62, "motor")
    # 顶部大接线盒：座 + 盒体 + 盖板 + 三个格兰头（左边那台是同规格的小盒）
    k.box((0.34, 0.18, 0.04), (0, 0, 0.775), mat="dark", name="tbox_seat")
    k.box((0.30, 0.16, 0.16), (0, 0, 0.86), mat="dark", name="tbox")
    k.box((0.32, 0.18, 0.014), (0, 0, 0.947), mat="steel", name="tbox_lid")
    for i, dy in enumerate((-0.05, 0.0, 0.05)):
        k.cyl(0.014, 0.035, (-0.155, dy, 0.86), axis=(1, 0, 0), mat="steel",
              name=f"tbox_g{i}", verts=12)
    return k


def finned_variable_speed_motor():
    """散热片调速电机：薄散热片 + 调速器盒。"""
    k = Kit("散热片调速电机")
    lib.motor(k, (0, 0, 0.5), axis=(1, 0, 0), r=0.22, L=0.62, fins=14,
              name="motor")
    _motor_extras(k, (0, 0, 0.5), 0.22, 0.62, "motor")
    # 调速器盒：压在机体顶部，带旋钮与散热片
    k.box((0.12, 0.15, 0.13), (0, 0, 0.845), mat="dark", name="drive_box")
    k.cyl(0.030, 0.020, (0, -0.082, 0.845), axis=(0, 1, 0), mat="accent",
          name="speed_knob", verts=18)
    for i in range(3):
        k.box((0.10, 0.012, 0.05), (-0.045 + i * 0.045, 0, 0.905),
              mat="steel", name=f"drive_fin{i}")
    return k
