"""卧式离心泵：蜗壳（圆盘泵体）+ 切向出口 + 轴向吸入 + 联轴器护罩 + 电机 + 公共底座。

轴向沿 X：这样"正视图"（看 XZ 面）就是标准泵侧视图。
"""
import math

from kit import Kit
import lib

MODELS = [
    {"id": "pump__horizontal-centrifugal-pump", "name": "卧式离心泵",
     "glb": "pump/horizontal-centrifugal-pump.glb",
     "svg": "svg/pump/horizontal-centrifugal-pump.svg", "build": "horizontal"},
]


def horizontal():
    """标准卧式离心泵总成：公共底架 + 泵壳 + 联轴器护罩 + 带散热筋电机。

    所有支腿都从底架顶面 z=0.22 起算，且由 lib.seat() 生成，保证没有悬空件。
    """
    k = Kit("卧式离心泵")
    x0 = 0.0          # 泵中心
    xm = 1.30         # 电机中心
    base_z = 0.22

    # 公共底架（长边沿 X），顶面正好 base_z
    lib.plinth(k, 2.95, 0.74, z_top=base_z, mat="dark", name="base",
               c=(0.42, 0.0))

    # 蜗壳（含泵脚）：圆盘泵体 + 前盖螺栓圈 + 切向出口 + 轴向吸入
    lib.pump_volute(k, (x0, 0.0, 0.64), axis=(1, 0, 0), r=0.44, th=0.40,
                    name="volute", base=base_z)
    # 后轴承箱 + 联轴器护罩（护罩自带托架，不悬空）
    k.cyl(0.20, 0.18, (x0 - 0.38, 0.0, 0.64), axis=(1, 0, 0), mat="dark",
          name="bearing", verts=28)
    k.cyl(0.175, 0.20, (x0 - 0.58, 0.0, 0.64), axis=(1, 0, 0), mat="accent",
          name="coupling_guard", verts=28)
    lib.seat(k, (x0 - 0.58, 0.0), base_z, 0.64 - 0.175, 0.14, 0.28,
             name="cguard_ped")

    # 电机：机体 + 散热筋 + 端盖 + 接线盒 + 底脚（带支座）
    lib.motor(k, (xm, 0.0, 0.64), axis=(1, 0, 0), r=0.24, L=0.56, fins=10,
              name="motor", base=base_z)
    return k
