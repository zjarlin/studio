"""Blender 批量建模入口。

  blender -b --python tools/blender/run.py -- <module> [<module> ...]

模块放 models/ 下，暴露 MODELS = [{name, glb, svg, view, build}, ...]，
build 是该模块里返回 Kit 的函数名。
"""
import importlib
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "models"))

ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
GLB_DIR = os.path.join(ROOT, "glb")
PARTS_DIR = os.path.join(ROOT, ".tools", "parts")

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if not argv:
    raise SystemExit("usage: blender -b --python run.py -- <module> ...")

ok = 0
bad = []
for mod_name in argv:
    mod = importlib.import_module(mod_name)
    for entry in mod.MODELS:
        kit = getattr(mod, entry["build"])()
        kit.finish()
        out = os.path.join(GLB_DIR, entry["glb"])
        parts = os.path.join(PARTS_DIR,
                             os.path.basename(entry["glb"]).replace(".glb", ".json"))
        size, tris = kit.export(out, parts)
        flag = ""
        if not (30_000 <= size <= 400_000):
            flag += f" SIZE_OUT({size})"
        if not (600 <= tris <= 12_000):
            flag += f" TRIS_OUT({tris})"
        if flag:
            bad.append(f"{entry['glb']}:{flag}")
        print(f"OK {entry['glb']} tris={tris} bytes={size}{flag}")
        ok += 1
print(f"DONE models={ok} warnings={len(bad)}")
for b in bad:
    print("WARN", b)
