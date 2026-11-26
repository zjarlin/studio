# GLB 设备模型生成规范

用 `three`（0.186.1，在 `/home/zjarlin/projects/water-treatment/ui/node_modules/three`）写 Node 脚本，
程序化拼装几何，再用 `GLTFExporter` 导出二进制 `.glb`。

## 落盘位置

`glb/<分类英文>/<名字拼音或编号>.glb`，分类用清单里的 `cat` 原文（如 `pump`、`valve`、`tank`、`water`）。
名字转 ASCII slug（无拼音则用 `item-01` 递增），**必须是 `[a-z0-9._-]`**。

## 硬性要求

1. 文件头 4 字节必须是 ASCII `glTF`（门禁按此判据）。
2. 单文件 30–400KB，三角面 800–6000。
3. 每个模型是**一台设备**，不是一堆散件：主体 + 明确的可识别部件（泵=蜗壳+进出口+底座；
   阀=阀体+阀杆+手轮；罐=罐体+封头+支腿）。
4. 单位：外接盒长边 1.0–3.0，Y 轴向上，底部贴 y=0，正面朝 +Z。
5. 材质用 `MeshStandardMaterial`，`metalness 0.35–0.7`、`roughness 0.35–0.6`，
   颜色取清单 `palette`（有就用，没有用 `#4d8d9d` / `#c6d2da` / `#344d60`）。
6. `GLTFExporter` 用 `{ binary: true }`；导出前 `scene.updateMatrixWorld(true)`。
7. 不加灯光、不加相机、不加动画，只要几何与材质。

## 自检

```bash
# magic 头必须是 glTF
for f in glb/**/*.glb; do head -c 4 -- "$f"; echo " $f"; done
# 三角面与字节
ls -l glb/*/*.glb | awk '{s+=$5} END {print "total bytes", s}'
```

报告真实命令与输出，以及每个模型的一句话部件说明。
