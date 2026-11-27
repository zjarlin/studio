"""Blender 批量构建入口：一次产出 GLB + 同源等轴测 SVG。

  blender -b --python tools/blender/run.py -- <module> [<module> ...]

模块放 models/ 下，暴露 MODELS = [{id, name, glb, svg, build}, ...]，
build 是模块内返回 Kit 的函数名。`glb` 为 None 时只出 SVG（纯图示件）。

GLB 只在目标清单里确实要 3D 时才写盘（避免 98 个模型撑爆仓库），
SVG 一律写盘 —— 它是等轴测投影，与 GLB 同一份几何。
"""
import importlib
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "models"))

ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
GLB_DIR = os.path.join(ROOT, "glb")
PARTS_DIR = os.path.join(ROOT, ".tools", "parts")
PROJECT = os.path.join(HERE, "project-svg.py")

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if not argv:
    raise SystemExit("usage: blender -b --python run.py -- <module> ...")

ok, warn = 0, []
for mod_name in argv:
    mod = importlib.import_module(mod_name)
    for entry in mod.MODELS:
        try:
            kit = getattr(mod, entry["build"])()
            kit.finish()
        except Exception as exc:                      # 单个模型失败不中断批次
            warn.append(f"{entry['id']}: build failed: {exc}")
            print(f"FAIL {entry['id']} {exc}")
            continue
        tag = entry["id"].replace("/", "_")
        parts = os.path.join(PARTS_DIR, tag + ".json")
        glb = entry.get("glb")
        tris = 0
        if glb:
            out = os.path.join(ROOT, glb) if glb.startswith('glb/') else os.path.join(GLB_DIR, glb)
            size, tris = kit.export(out, parts)
            if not (30_000 <= size <= 400_000):
                warn.append(f"{glb}: SIZE_OUT({size})")
            if not (600 <= tris <= 8_000):
                warn.append(f"{glb}: TRIS_OUT({tris})")
        else:
            os.makedirs(PARTS_DIR, exist_ok=True)
            with open(parts, "w", encoding="utf-8") as f:
                json.dump({"name": kit.name, "bbox": kit.bbox, "parts": kit.parts},
                          f, ensure_ascii=False, separators=(",", ":"))
            tris = kit.stats()[0]
        svg = os.path.join(ROOT, entry["svg"])
        os.makedirs(os.path.dirname(svg), exist_ok=True)
        r = subprocess.run([sys.executable, PROJECT, parts, svg],
                           capture_output=True, text=True)
        if r.returncode != 0:
            warn.append(f"{entry['svg']}: svg failed: {r.stderr.strip()[:120]}")
            print(f"FAILSVG {entry['svg']}")
        else:
            print(f"OK {entry['id']} tris={tris} svg={os.path.getsize(svg)}B")
        ok += 1
print(f"DONE models={ok} warnings={len(warn)}")
for w in warn:
    print("WARN", w)
