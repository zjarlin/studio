"""scada-resource Blender 建模工具箱（无头）。

一份参数化实体几何 → 两个产物：
  1. GLB（真实网格，导出时自动转 Y-up，底面 y=0，长边 2.0）
  2. parts JSON（零件世界坐标 + 旋转体截面），供 project-svg.py 正交投影出同源 SVG

建模坐标系：Z 轴向上，长度单位米（物理尺寸），`finish()` 统一归一化。
"""
import bpy
import bmesh
import json
import math
import os
from mathutils import Matrix, Vector

TARGET_LONG_EDGE = 2.0
SMOOTH_ANGLE = math.radians(35)   # 超过这个夹角的相邻面保持硬边

# hex, metallic, roughness —— 全站统一调色板
PALETTE = {
    "body":   ("4d8d9d", 0.55, 0.45),
    "shell":  ("c6d2da", 0.60, 0.40),
    "dark":   ("344d60", 0.50, 0.50),
    "accent": ("daa65d", 0.70, 0.35),
    "steel":  ("8fa3b0", 0.65, 0.42),
    "glass":  ("dfe9f1", 0.35, 0.35),
}


def hex2rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))


def V(*a):
    return Vector(a) if len(a) == 3 else Vector(a[0])


def head_profile(r, h, n=9):
    """椭圆封头：从 (r,0) 收到轴上的 (0,h)。"""
    pts = []
    for i in range(n + 1):
        t = (math.pi / 2) * i / n
        pts.append((r * math.cos(t), h * math.sin(t)))
    return pts


def cone_profile(r, h_top, n=1):
    return [(r, 0.0), (0.0, h_top)]


class Kit:
    def __init__(self, name="model"):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.name = name
        self.parts = []
        self.objs = []
        self._mats = {}
        self.up = "Z"   # 建模时的竖直轴

    # ---------------- material ----------------
    def mat(self, key):
        if key in self._mats:
            return self._mats[key]
        hx, metal, rough = PALETTE[key]
        m = bpy.data.materials.new("m_" + key)
        m.use_nodes = True
        b = m.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*hex2rgb(hx), 1.0)
        b.inputs["Metallic"].default_value = metal
        b.inputs["Roughness"].default_value = rough
        self._mats[key] = m
        return m

    def _register(self, obj, part, matkey):
        obj.name = part.get("name") or part["k"]
        obj.data.materials.clear()
        obj.data.materials.append(self.mat(matkey))
        self.objs.append(obj)
        self.parts.append(part)
        return obj

    # ---------------- primitives ----------------
    def cyl(self, r, h, c, axis=(0, 0, 1), mat="body", name="", verts=40, r2=None):
        a = Vector(axis).normalized()
        rot = Vector((0, 0, 1)).rotation_difference(a).to_euler()
        if r2 is None:
            bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, location=c,
                                                rotation=rot, vertices=verts)
        else:
            bpy.ops.mesh.primitive_cone_add(radius1=r, radius2=r2, depth=h,
                                            location=c, rotation=rot, vertices=verts)
        o = bpy.context.active_object
        return self._register(o, {"k": "cyl" if r2 is None else "cone", "c": list(c),
                                 "axis": list(a), "r": r, "r2": r2, "h": h,
                                 "mat": mat, "name": name}, mat)

    def tube(self, ro, ri, h, c, axis=(0, 0, 1), mat="shell", name="", verts=48):
        a = Vector(axis).normalized()
        rot = Vector((0, 0, 1)).rotation_difference(a).to_euler()
        bpy.ops.mesh.primitive_cylinder_add(radius=ro, depth=h, location=c,
                                            rotation=rot, vertices=verts)
        outer = bpy.context.active_object
        bpy.ops.mesh.primitive_cylinder_add(radius=ri, depth=h * 1.02, location=c,
                                            rotation=rot, vertices=verts)
        inner = bpy.context.active_object
        mod = outer.modifiers.new("bore", "BOOLEAN")
        mod.operation = "DIFFERENCE"
        mod.object = inner
        bpy.ops.object.select_all(action="DESELECT")
        outer.select_set(True)
        bpy.context.view_layer.objects.active = outer
        bpy.ops.object.modifier_apply(modifier=mod.name)
        bpy.data.objects.remove(inner, do_unlink=True)
        return self._register(outer, {"k": "tube", "c": list(c), "axis": list(a),
                                     "r": ro, "ri": ri, "h": h,
                                     "mat": mat, "name": name}, mat)

    def box(self, size, c, rot=(0, 0, 0), mat="dark", name=""):
        """长方体：尺寸**烘进网格顶点**，不用 object.scale 存。

        这是被坑过的地方：finish() 会把每个对象的 scale 统一设为归一化系数 s，
        如果长宽高存在 object.scale 上，会被直接覆盖掉 —— 所有方块退化成
        等边立方体（GLB 里看着像一块块黑方盒，而 SVG 因为按 parts 记录的
        size 投影所以看起来又是对的，两边就此分叉）。
        """
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=c, rotation=rot)
        o = bpy.context.active_object
        sx, sy, sz = size
        o.data.transform(Matrix.Diagonal((sx, sy, sz, 1.0)))
        return self._register(o, {"k": "box", "c": list(c), "size": list(size),
                                 "rot": list(rot), "mat": mat, "name": name}, mat)

    def sphere(self, r, c, mat="steel", name="", segs=24, rings=12):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=c, segments=segs,
                                             ring_count=rings)
        o = bpy.context.active_object
        return self._register(o, {"k": "sphere", "c": list(c), "r": r,
                                 "mat": mat, "name": name}, mat)

    def torus(self, R, r, c, axis=(0, 0, 1), mat="steel", name="", major=36, minor=12):
        a = Vector(axis).normalized()
        rot = Vector((0, 0, 1)).rotation_difference(a).to_euler()
        bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, location=c,
                                         rotation=rot, major_segments=major,
                                         minor_segments=minor)
        o = bpy.context.active_object
        return self._register(o, {"k": "torus", "c": list(c), "axis": list(a),
                                 "R": R, "r": r, "mat": mat, "name": name}, mat)

    def swept(self, pts, r, mat="body", name="sweep", segs=14, cap=True):
        """沿折线扫掠圆截面 —— 真正的弯管/弯头。

        与「一堆圆柱拼接」不同：相邻截面共享顶点，表面连续、无接缝、
        壁厚均匀，导出的 GLB 是干净的水密管件。投影时按 2D 偏移带绘制。
        """
        P = [Vector(q) for q in pts]
        # 去掉重复点
        clean = [P[0]]
        for q in P[1:]:
            if (q - clean[-1]).length > 1e-6:
                clean.append(q)
        P = clean
        if len(P) < 2:
            raise ValueError("swept needs >= 2 points")

        # 每个点的切向 + 平行传输参考系（避免扭转）
        tans = []
        for i in range(len(P)):
            if i == 0:
                t = P[1] - P[0]
            elif i == len(P) - 1:
                t = P[-1] - P[-2]
            else:
                t = (P[i + 1] - P[i - 1])
            tans.append(t.normalized())

        ref = Vector((0, 0, 1))
        if abs(tans[0].dot(ref)) > 0.95:
            ref = Vector((1, 0, 0))
        u = (ref - tans[0] * ref.dot(tans[0])).normalized()
        frames = []
        for i, t in enumerate(tans):
            if i:
                prev = tans[i - 1]
                axis = prev.cross(t)
                if axis.length < 1e-6:
                    pass
                else:
                    axis.normalize()
                    ang = math.acos(max(-1.0, min(1.0, prev.dot(t))))
                    u = (u * math.cos(ang) +
                         axis.cross(u) * math.sin(ang) +
                         axis * axis.dot(u) * (1 - math.cos(ang)))
            u = (u - t * u.dot(t)).normalized()
            v = t.cross(u).normalized()
            frames.append((u, v))

        me = bpy.data.meshes.new(name or "sweep")
        bm = bmesh.new()
        rings = []
        for (p, (u, v)) in zip(P, frames):
            rings.append([bm.verts.new(p + (u * math.cos(2 * math.pi * k / segs) +
                                            v * math.sin(2 * math.pi * k / segs)) * r)
                          for k in range(segs)])
        for a, b in zip(rings, rings[1:]):
            for k in range(segs):
                k2 = (k + 1) % segs
                bm.faces.new((a[k], a[k2], b[k2], b[k]))
        if cap:
            bm.faces.new(tuple(reversed(rings[0])))
            bm.faces.new(tuple(rings[-1]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
        me.calc_loop_triangles()
        vol = 0.0
        for tri in me.loop_triangles:
            v0, v1, v2 = (me.vertices[i].co for i in tri.vertices)
            vol += v0.dot(v1.cross(v2)) / 6.0
        if vol < 0:
            me.flip_normals()
        o = bpy.data.objects.new(name or "sweep", me)
        bpy.context.collection.objects.link(o)
        return self._register(o, {"k": "swept", "pts": [list(q) for q in P],
                                 "r": r, "mat": mat, "name": name}, mat)

    def elbow(self, start, tangent, normal, bend_r, sweep_deg, r, mat="body",
              name="elbow", n=16, segs=14):
        """圆弧弯头：由起点、切向、指向圆心的法向、弯曲半径、扫掠角决定。"""
        t = Vector(tangent).normalized()
        nr = Vector(normal).normalized()
        C = Vector(start) + bend_r * nr
        pts = []
        for i in range(n + 1):
            th = math.radians(sweep_deg) * i / n
            pts.append(tuple(C + bend_r * (-math.cos(th) * nr + math.sin(th) * t)))
        self.swept(pts, r, mat=mat, name=name, segs=segs)
        # 返回末端点与末端切向，供接管/法兰正确对齐
        th = math.radians(sweep_deg)
        end_t = (math.sin(th) * nr + math.cos(th) * t).normalized()
        return (tuple(pts[-1]), tuple(end_t))

    def revolve(self, profile, c=(0, 0, 0), mat="body", name="", segs=48,
                axis=(0, 0, 1)):
        """旋转体：profile = [(r, z), ...]，绕轴旋转 360°。罐体/阀体/锥斗/封头都用它。"""
        a = Vector(axis).normalized()
        me = bpy.data.meshes.new(name or "rev")
        bm = bmesh.new()
        vs = [bm.verts.new((q[0], 0.0, q[1])) for q in profile]
        edges = [bm.edges.new((vs[i], vs[i + 1])) for i in range(len(vs) - 1)]
        bmesh.ops.spin(bm, geom=vs + edges, axis=(0, 0, 1), steps=segs,
                       angle=2 * math.pi, cent=(0, 0, 0))
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
        me.calc_loop_triangles()
        vol = 0.0
        for tri in me.loop_triangles:
            v0, v1, v2 = (me.vertices[i].co for i in tri.vertices)
            vol += v0.dot(v1.cross(v2)) / 6.0
        if vol < 0:
            me.flip_normals()
        o = bpy.data.objects.new(name or "rev", me)
        bpy.context.collection.objects.link(o)
        o.location = Vector(c)
        o.rotation_euler = Vector((0, 0, 1)).rotation_difference(a).to_euler()
        bpy.context.view_layer.update()
        return self._register(o, {"k": "revolve", "c": list(c),
                                 "axis": list(a),
                                 "profile": [list(q) for q in profile],
                                 "mat": mat, "name": name}, mat)

    # ---------------- composites ----------------
    def bolts(self, n, ring_r, r, h, c, axis=(0, 0, 1), mat="steel", name="bolt"):
        a = Vector(axis).normalized()
        helper = Vector((1, 0, 0)) if abs(a.x) < 0.9 else Vector((0, 1, 0))
        u = a.cross(helper).normalized()
        v = a.cross(u).normalized()
        out = []
        for i in range(n):
            t = 2 * math.pi * i / n
            p = Vector(c) + (u * math.cos(t) + v * math.sin(t)) * ring_r
            out.append(self.cyl(r, h, tuple(p), axis=a, mat=mat,
                                name=f"{name}{i}", verts=6))
        return out

    def pipe(self, pts, r, mat="body", name="pipe", verts=20):
        out = []
        pts = [Vector(p) for p in pts]
        for i in range(len(pts) - 1):
            p0, p1 = pts[i], pts[i + 1]
            d = p1 - p0
            if d.length < 1e-6:
                continue
            out.append(self.cyl(r, d.length, tuple((p0 + p1) / 2), axis=tuple(d),
                                mat=mat, name=f"{name}_s{i}", verts=verts))
        for i in range(1, len(pts) - 1):
            out.append(self.sphere(r, tuple(pts[i]), mat=mat,
                                   name=f"{name}_j{i}", segs=14, rings=8))
        return out

    def flange(self, r, at, axis=(0, 0, 1), thick=None, mat="steel", name="flange",
               n_bolts=8):
        thick = thick if thick is not None else max(0.03, r * 0.16)
        a = Vector(axis).normalized()
        f = self.tube(r, r * 0.55, thick, at, axis=a, mat=mat, name=name)
        self.bolts(n_bolts, r * 0.78, max(0.012, r * 0.07), thick * 1.5, at,
                   axis=a, name=name + "_b")
        return f

    def nozzle(self, r, pts, mat="body", name="nozzle", n_bolts=8, flange_r=None):
        """接管：折线管 + 末端法兰。"""
        self.pipe(pts, r, mat=mat, name=name)
        end = Vector(pts[-1])
        d = (end - Vector(pts[-2])).normalized()
        self.flange(flange_r or r * 1.55, tuple(end), axis=tuple(d),
                    mat="steel", name=name + "_fl", n_bolts=n_bolts)

    # ---------------- determinism ----------------
    def _canonical(self, o):
        """把网格重写成**唯一的规范形式**，让同源重建得到逐字节相同的 GLB。

        为什么需要：`bpy.ops.mesh.primitive_uv_sphere_add` 与
        `bmesh.ops.remove_doubles`（revolve 的极点焊接）产出的顶点坐标是稳定的，
        但**面的排列顺序、每个面的环起点**每次进程都不一样 —— Blender 内部用
        指针哈希序遍历，跟 PYTHONHASHSEED 无关，改不了。
        glTF 导出器按面顺序逐角分裂顶点，于是顶点顺序、索引缓冲、accessor 表
        全部跟着漂，同一份源码两次构建会得到两个不同的 GLB（曾实测 32/99 个
        文件字节不同，两个连长度都变）。

        修法不是去改 Blender，而是建完就把它拍平：
          1. 顶点不动（本来确定），按原顺序建回；
          2. 每个面的环起点旋到最小顶点下标（保持绕向）；
          3. 面按规范化后的顶点元组排序 → 面的顺序与起点彻底固定；
          4. UV 跟着环一起旋（否则 UV 仍会漂）；
          5. 平滑/锐边仍交给 shade_auto_smooth（顺序排好之后）。

        注意这是**重排**不是重算：几何一个字节都不变，只是书写顺序确定。
        """
        me = o.data
        if me is None or not len(me.polygons):
            return
        uvl = me.uv_layers.active
        uvname = uvl.name if uvl else None
        uvdata = uvl.data if uvl else None
        faces = []
        for p in me.polygons:
            lo, n = p.loop_start, p.loop_total
            idx = [me.loops[i].vertex_index for i in range(lo, lo + n)]
            uvs = tuple((float(uvdata[i].uv[0]), float(uvdata[i].uv[1]))
                        for i in range(lo, lo + n)) if uvdata else ()
            k = idx.index(min(idx))
            if k:
                idx = idx[k:] + idx[:k]
                uvs = uvs[k:] + uvs[:k]
            faces.append((tuple(idx), p.material_index, uvs))
        faces.sort()

        co = [v.co.copy() for v in me.vertices]
        bm = bmesh.new()
        bv = [bm.verts.new(c) for c in co]
        bm.verts.index_update()
        lay = bm.loops.layers.uv.new(uvname or "UVMap") if uvdata else None
        for idx, mi, uvs in faces:
            f = bm.faces.new([bv[i] for i in idx])
            f.material_index = mi
            f.smooth = True
            if lay:
                for l, u in zip(f.loops, uvs):
                    l[lay].uv = u
        bm.verts.index_update()
        bm.normal_update()

        # 平滑/锐边仍走 Blender 自己的 shade_auto_smooth（在 finish() 里，
        # 排好序之后调）。曾经试过在这里按 calc_face_angle 自己判，结果有 11 个
        # 网格的法线跟原版不一致 —— 算子的"角度"语义跟我猜的不完全一样，
        # 白白改掉着色。既然确定性只跟面顺序有关，就别动着色这条链。

        # 三角剖分**不在这里做**：导出器自己切四边形，规则由几何决定（取较优的
        # 那条对角线），实测跨进程稳定。若改成固定扇形，曲面上的四边形会被切在
        # 较差的一条对角线上 —— 逐字节确实更"确定"，但渲染会真的变差。
        bm.to_mesh(me)
        bm.free()
        me.update()

    # ---------------- finishing ----------------
    def _bbox(self):
        bpy.context.view_layer.update()
        lo = Vector((1e9, 1e9, 1e9))
        hi = Vector((-1e9, -1e9, -1e9))
        for o in self.objs:
            for corner in o.bound_box:
                w = o.matrix_world @ Vector(corner)
                lo = Vector((min(lo.x, w.x), min(lo.y, w.y), min(lo.z, w.z)))
                hi = Vector((max(hi.x, w.x), max(hi.y, w.y), max(hi.z, w.z)))
        return lo, hi

    def finish(self, target=TARGET_LONG_EDGE):
        bpy.ops.object.select_all(action="SELECT")
        lo, hi = self._bbox()
        dim = hi - lo
        s = target / max(dim.x, dim.y, dim.z, 1e-6)
        cx, cy, z0 = (lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z
        for o in self.objs:
            o.location = Vector(((o.location.x - cx) * s,
                                 (o.location.y - cy) * s,
                                 (o.location.z - z0) * s))
            o.scale = (s, s, s)
        bpy.ops.object.select_all(action="SELECT")
        bpy.context.view_layer.objects.active = self.objs[0]
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        bpy.context.view_layer.update()
        for o in self.objs:                    # 见 _canonical：先拍平面顺序
            self._canonical(o)
        try:                                   # 再让算子按它自己的语义标锐边
            bpy.ops.object.shade_auto_smooth(angle=SMOOTH_ANGLE)
        except Exception:
            for o in self.objs:
                for p in o.data.polygons:
                    p.use_smooth = True
        for p in self.parts:
            if "c" in p:
                p["c"] = [(p["c"][0] - cx) * s, (p["c"][1] - cy) * s,
                          (p["c"][2] - z0) * s]
            for kk in ("r", "r2", "h", "R", "ri"):
                if p.get(kk) is not None:
                    p[kk] = p[kk] * s
            if "size" in p:
                p["size"] = [v * s for v in p["size"]]
            if "profile" in p:
                p["profile"] = [[v[0] * s, v[1] * s] for v in p["profile"]]
            if "pts" in p:      # swept 的中心线同样要跟着归一化
                p["pts"] = [[(q[0] - cx) * s, (q[1] - cy) * s, (q[2] - z0) * s]
                            for q in p["pts"]]
        lo2, hi2 = self._bbox()
        self.bbox = {"min": list(lo2), "max": list(hi2)}
        return self

    def stats(self):
        tris = 0
        for o in self.objs:
            o.data.calc_loop_triangles()
            tris += len(o.data.loop_triangles)
        return tris, len(self.objs)

    def export(self, glb_path, json_path=None):
        os.makedirs(os.path.dirname(glb_path), exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=glb_path, export_format="GLB",
                                  export_apply=True, export_yup=True)
        tris, n = self.stats()
        size = os.path.getsize(glb_path)
        if json_path:
            os.makedirs(os.path.dirname(json_path), exist_ok=True)
            payload = {"name": self.name, "bbox": self.bbox, "parts": self.parts}
            with open(json_path, "w", encoding="utf-8") as f:
                json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
        print(f"EXPORTED {glb_path} bytes={size} tris={tris} parts={n}")
        return size, tris
