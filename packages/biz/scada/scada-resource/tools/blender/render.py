"""GLB 预览渲染（无头，Cycles CPU）。

  blender -b --python tools/blender/render.py -- <in.glb> <out.png> [azimuth_deg] [elev_deg]

相机用 track-to 对准包围盒中心，三点布光；用于肉眼确认「像不像那台设备」。
"""
import math
import os
import sys

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
glb, out = argv[0], argv[1]
azim = float(argv[2]) if len(argv) > 2 else 38.0
elev = float(argv[3]) if len(argv) > 3 else 22.0
res = int(argv[4]) if len(argv) > 4 else 640

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
sc = bpy.context.scene

lo = Vector((1e9,) * 3)
hi = Vector((-1e9,) * 3)
for o in sc.objects:
    if o.type != "MESH":
        continue
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c)
        lo = Vector((min(lo.x, w.x), min(lo.y, w.y), min(lo.z, w.z)))
        hi = Vector((max(hi.x, w.x), max(hi.y, w.y), max(hi.z, w.z)))
ctr = (lo + hi) / 2
radius = max((hi - lo).length / 2, 1e-3)

cam_data = bpy.data.cameras.new("cam")
cam_data.lens = 50
cam = bpy.data.objects.new("cam", cam_data)
sc.collection.objects.link(cam)
dist = radius * 3.35   # lens 50 时 2.78r 刚好贴边，留一成余量
a, e = math.radians(azim), math.radians(elev)
cam.location = ctr + Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e),
                             math.sin(e))) * dist
sc.camera = cam
tgt = bpy.data.objects.new("tgt", None)
sc.collection.objects.link(tgt)
tgt.location = ctr
con = cam.constraints.new("TRACK_TO")
con.target = tgt
con.track_axis = "TRACK_NEGATIVE_Z"
con.up_axis = "UP_Y"

# 地面
bpy.ops.mesh.primitive_plane_add(size=radius * 12, location=(ctr.x, ctr.y, lo.z - 0.002))
ground = bpy.context.active_object
gm = bpy.data.materials.new("ground")
gm.use_nodes = True
gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (.90, .92, .94, 1)
gm.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.85
ground.data.materials.append(gm)

# 布光
key = bpy.data.lights.new("key", "AREA")
key.energy = 260 * radius * radius
key.size = radius * 3
ko = bpy.data.objects.new("key", key)
ko.location = ctr + Vector((-radius * 2.2, -radius * 2.6, radius * 3.2))
sc.collection.objects.link(ko)
kc = ko.constraints.new("TRACK_TO")
kc.target = tgt
kc.track_axis = "TRACK_NEGATIVE_Z"
kc.up_axis = "UP_Y"

fill = bpy.data.lights.new("fill", "AREA")
fill.energy = 90 * radius * radius
fill.size = radius * 4
fo = bpy.data.objects.new("fill", fill)
fo.location = ctr + Vector((radius * 3.0, -radius * 1.2, radius * 1.4))
sc.collection.objects.link(fo)
fc = fo.constraints.new("TRACK_TO")
fc.target = tgt
fc.track_axis = "TRACK_NEGATIVE_Z"
fc.up_axis = "UP_Y"

world = bpy.data.worlds.new("w")
sc.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (0.93, 0.95, 0.97, 1)
bg.inputs[1].default_value = 0.35

sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = 24
sc.cycles.use_denoising = True
sc.view_settings.view_transform = 'AgX'
sc.view_settings.look = 'AgX - Base Contrast'
sc.render.resolution_x = res
sc.render.resolution_y = int(res * 0.78)
sc.render.film_transparent = False
sc.render.image_settings.file_format = "PNG"
sc.render.filepath = out
os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
bpy.ops.render.render(write_still=True)
print("RENDERED", out, os.path.getsize(out))
