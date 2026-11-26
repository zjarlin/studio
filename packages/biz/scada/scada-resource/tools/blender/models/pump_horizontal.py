"""卧式离心泵：蜗壳（圆盘泵体）+ 切向出口 + 轴向吸入 + 联轴器护罩 + 电机 + 公共底座。

轴向沿 X：这样"正视图"（看 XZ 面）就是标准泵侧视图。
"""
import math

from kit import Kit

MODELS = [
    {"name": "卧式离心泵", "glb": "pump/horizontal-centrifugal-pump.glb",
     "svg": "pump/卧式离心泵.svg", "view": "front", "build": "horizontal"},
]


def horizontal():
    k = Kit("卧式离心泵")
    x0 = 0.0          # 泵中心
    xm = 1.28         # 电机中心

    # 公共底座（长边沿 X）+ 两条支脚
    k.box((2.60, 0.72, 0.09), (0.30, 0.00, 0.10), mat="dark", name="base")
    for x in (-0.72, 0.30, 1.32, 2.06):
        k.box((0.18, 0.64, 0.11), (x, 0.00, 0.05), mat="dark", name="foot")

    # 蜗壳：轴线沿 X 的圆盘
    k.cyl(0.46, 0.40, (x0, 0.0, 0.62), axis=(1, 0, 0), mat="body",
          name="volute", verts=48)
    # 前盖（带螺栓圈）+ 后盖
    k.flange(0.40, (x0 + 0.23, 0.0, 0.62), axis=(1, 0, 0), thick=0.05,
             mat="steel", name="cover", n_bolts=10)
    k.cyl(0.34, 0.05, (x0 - 0.22, 0.0, 0.62), axis=(1, 0, 0), mat="steel",
          name="back_cover", verts=32)

    # 切向出口：从蜗壳顶部升起，末端法兰
    k.pipe([(x0 + 0.14, 0.0, 0.92), (x0 + 0.14, 0.0, 1.26)], 0.115, mat="body",
           name="outlet")
    k.flange(0.175, (x0 + 0.14, 0.0, 1.28), axis=(0, 0, 1), mat="steel",
             name="outlet_flange", n_bolts=8)
    k.pipe([(x0, 0.0, 1.02), (x0 + 0.14, 0.0, 1.02)], 0.115, mat="body",
           name="outlet_elbow")

    # 轴向吸入接管 + 法兰
    k.cyl(0.15, 0.24, (x0 + 0.38, 0.0, 0.62), axis=(1, 0, 0), mat="body",
          name="suction", verts=28)
    k.flange(0.235, (x0 + 0.52, 0.0, 0.62), axis=(1, 0, 0), mat="steel",
             name="suction_flange", n_bolts=8)

    # 轴承箱 + 联轴器护罩
    k.cyl(0.20, 0.18, (x0 - 0.36, 0.0, 0.62), axis=(1, 0, 0), mat="dark",
          name="bearing", verts=28)
    k.cyl(0.175, 0.20, (x0 - 0.54, 0.0, 0.62), axis=(1, 0, 0), mat="accent",
          name="coupling_guard", verts=28)

    # 电机：机体 + 散热筋 + 端盖 + 接线盒
    k.cyl(0.24, 0.56, (xm, 0.0, 0.62), axis=(1, 0, 0), mat="body",
          name="motor", verts=36)
    for i in range(10):
        a = 2 * math.pi * i / 10
        k.box((0.46, 0.035, 0.05),
              (xm, 0.243 * math.cos(a), 0.62 + 0.243 * math.sin(a)),
              rot=(-a, 0, 0), mat="body", name=f"fin{i}")
    k.cyl(0.235, 0.06, (xm + 0.30, 0.0, 0.62), axis=(1, 0, 0), mat="steel",
          name="motor_end", verts=32)
    k.box((0.16, 0.14, 0.10), (xm, 0.0, 0.90), mat="dark", name="terminal_box")
    # 电机底脚
    k.box((0.16, 0.50, 0.10), (xm - 0.20, 0.0, 0.26), mat="dark", name="motor_foot_a")
    k.box((0.16, 0.50, 0.10), (xm + 0.20, 0.0, 0.26), mat="dark", name="motor_foot_b")

    # 泵体支脚
    k.box((0.16, 0.46, 0.12), (x0 - 0.14, 0.0, 0.28), mat="dark", name="pump_foot_a")
    k.box((0.16, 0.46, 0.12), (x0 + 0.16, 0.0, 0.28), mat="dark", name="pump_foot_b")
    return k
