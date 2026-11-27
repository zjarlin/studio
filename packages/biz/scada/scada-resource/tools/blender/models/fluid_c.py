"""流体 C：补齐 targets 里登记但从未建模的两台。"""
from kit import Kit
import lib
import math

TAU = 2 * math.pi

MODELS = [
    {"id": "pump__three-lobe-centrifugal-pump", "name": "三叶离心泵",
     "glb": "glb/pump/three-lobe-centrifugal-pump.glb",
     "svg": "svg/pump/三叶离心泵.svg", "build": "three_lobe_centrifugal_pump"},
    {"id": "valve__safety-relief-valve", "name": "安全阀",
     "glb": "glb/valve/safety-relief-valve.glb",
     "svg": "svg/valve/安全阀.svg", "build": "safety_relief_valve"},
]


def three_lobe_centrifugal_pump():
    k = Kit("三叶离心泵")

    # 公共底座
    lib.plinth(k, 2.8, 0.68, z_top=0.22, mat="dark", name="base", c=(0.42, 0.0))

    # 蜗壳泵体
    r_vol = 0.44
    th_vol = 0.40
    lib.pump_volute(k, (0.0, 0.0, 0.64), axis=(1, 0, 0), r=r_vol, th=th_vol,
                    name="volute", base=0.22)

    # 三叶叶轮：三片 120° 均布的径向叶片
    blade_r = 0.30          # 根部半径
    blade_h = 0.12          # 轴向厚度
    blade_len = 0.35        # 径向长度
    for i in range(3):
        ang = TAU * i / 3
        cx = blade_r * math.cos(ang)
        cy = blade_r * math.sin(ang)
        z0 = 0.22 + th_vol - blade_h/2
        k.box((blade_len, 0.08, blade_h),
              (cx, cy, z0),
              mat="body", name=f"blade{i}")

    # 泵盖/密封压盖
    k.cyl(0.48, 0.07, (0.0, 0.0, 0.64 + 0.035), axis=(1, 0, 0), mat="shell",
          name="cover", verts=36)

    # 轴 + 联轴器护罩
    k.cyl(0.07, 0.30, (0.0, 0.0, 0.64), axis=(1, 0, 0), mat="steel",
          name="shaft", verts=16)
    k.cyl(0.15, 0.12, (0.0, 0.0, 0.64), axis=(1, 0, 0), mat="accent",
          name="coupling_guard", verts=28)

    # 电机
    lib.motor(k, (1.30, 0.0, 0.64), axis=(1, 0, 0), r=0.24, L=0.56, fins=10,
              name="motor", base=0.22)

    # 吸入口（轴向，端面法兰）
    k.cyl(0.30, 0.20, (0.35, 0.0, 0.64), axis=(1, 0, 0), mat="body",
          name="inlet", verts=26)
    k.flange(0.48, (0.60, 0.0, 0.64), axis=(1, 0, 0), thick=0.045,
             mat="steel", name="sfl", n_bolts=8)

    # 排出口（径向向上，法兰）
    k.pipe([(0.0, 0.0, 0.64 + r_vol * 0.70), (0.0, 0.0, 0.64 + r_vol * 1.42)],
           r_vol * 0.25, mat="body", name="outlet_pipe")
    k.flange(r_vol * 0.38, (0.0, 0.0, 0.64 + r_vol * 1.44), axis=(0, 0, 1), mat="steel",
             name="ofl", n_bolts=8)

    return k


def safety_relief_valve():
    k = Kit("安全阀")

    # 公共基准面 (底座)
    lib.plinth(k, 1.2, 0.8, z_top=0.22, mat="dark", name="base", c=(0.6, 0.0))

    # 阀体
    r_valve = 0.24
    lib.valve_body(k, (0.0, 0.0, 0.44), axis=(1, 0, 0), r=r_valve, L=0.55,
                   name="vbody")

    # 阀盖/阀帽
    lib.valve_bonnet(k, (0.0, 0.0, 0.95), h=0.30, r=r_valve*0.5, name="bonnet")

    # 顶部弹簧罩：几个 torus 堆叠表示
    for i in range(3):
        z_off = 0.95 + i * 0.07
        k.torus(r_valve*0.12, 0.03, (0.0, 0.0, z_off), axis=(0, 0, 1),
                mat="accent", name=f"spring_cover{i}", major=24, minor=8)

    # 顶部调节螺杆 + 锁紧螺母 + 顶帽
    k.cyl(r_valve*0.04, 0.18, (0.0, 0.0, 1.15), mat="steel", name="adjust_screw", verts=12)
    k.cyl(r_valve*0.08, 0.04, (0.0, 0.0, 1.28), mat="steel", name="locknut", verts=12)
    k.cyl(r_valve*0.10, 0.03, (0.0, 0.0, 1.35), mat="dark", name="cap", verts=12)

    # 泄放出口：从阀体侧面斜向伸出的短管 + 法兰
    k.pipe([(r_valve*0.30, 0.0, 0.44), (r_valve*0.30, 0.0, 0.85)], r_valve*0.18,
           mat="body", name="bleed_pipe")
    k.flange(r_valve*0.40, (r_valve*0.30, 0.0, 0.87), axis=(0, 0, 1), mat="steel",
             name="bleed_fl", n_bolts=6)

    # 提升扳手：一根斜向伸出的细杆 + 端部小把手
    # 手柄杆：从阀体侧面斜向上伸出
    stem_r = r_valve*0.018
    stem_len = 0.45
    stem_c = (r_valve*0.35, 0.0, 0.55)
    stem_axis = (0.707, 0, 0.707)
    k.cyl(stem_r, stem_len, stem_c, axis=stem_axis, mat="steel",
          name="hand_stem", verts=12)
    
    # 小把手：紧贴在手柄杆端部（让其与 hand_stem 相交）
    # 杆的端点 = center + axis * (len/2)
    stem_end = (stem_c[0] + stem_axis[0] * stem_len/2,
                stem_c[1] + stem_axis[1] * stem_len/2,
                stem_c[2] + stem_axis[2] * stem_len/2)
    # 把手尺寸稍大一点以确保相交
    k.box((r_valve*0.12, r_valve*0.06, r_valve*0.06),
          stem_end,
          mat="dark", name="hand_handle")

    # 出口（阀体另一侧）法兰
    k.flange(r_valve*0.55, (-r_valve*0.30, 0.0, 0.44), axis=(1, 0, 0), mat="steel",
             name="out_fl", n_bolts=8)

    return k
