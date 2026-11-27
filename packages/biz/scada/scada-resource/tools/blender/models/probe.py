"""管线验证：三个典型设备，确认 lib.py 的装配件可用。"""
from kit import Kit
import lib

MODELS = [
    {"id": "tank__vertical-storage-tank", "name": "立式储罐",
     "glb": "glb/tank/vertical-storage-tank.glb",
     "svg": "svg/tank/vertical-storage-tank.svg", "build": "tank"},
    {"id": "valve__flanged-gate-valve", "name": "法兰闸阀",
     "glb": "glb/valve/flanged-gate-valve.glb",
     "svg": "svg/valve/flanged-gate-valve.svg", "build": "gate"},
    {"id": "heat__shell-tube-heat-exchanger", "name": "管壳式换热器",
     "glb": "glb/heat/shell-tube-heat-exchanger.glb",
     "svg": "svg/heat/shell-tube-heat-exchanger.svg", "build": "hx"},
]


def tank():
    k = Kit("立式储罐")
    lib.tank_vertical(k, (0, 0, 0.24), r=0.62, h=1.35, mat="shell", name="shell",
                      top="ellipse", bottom="ellipse", legs_h=0.24, rail=True)
    # 侧人孔 + 液位计
    k.cyl(0.13, 0.08, (0.62, 0, 0.95), axis=(1, 0, 0), mat="steel", name="manhole",
          verts=20)
    k.pipe([(0.60, 0, 0.42), (0.68, 0, 0.42), (0.68, 0, 1.30), (0.60, 0, 1.30)],
           0.028, mat="accent", name="level")
    # 底部出口
    k.pipe([(0, 0, 0.24), (0, 0, 0.10), (0.0, 0.36, 0.10)], 0.07, mat="body",
           name="drain")
    return k


def gate():
    k = Kit("法兰闸阀")
    lib.gate_valve(k, (0, 0, 0.42), axis=(1, 0, 0), r=0.26, L=0.62, name="gv")
    return k


def hx():
    k = Kit("管壳式换热器")
    lib.heat_exchanger(k, (0, 0, 0.55), r=0.34, L=1.15, axis=(1, 0, 0), name="hx")
    for s in (-1, 1):
        k.box((0.24, 0.48, 0.55), (s * 0.55, 0, 0.275), mat="dark",
              name=f"sad{s}")
    return k
