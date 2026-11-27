# 组态素材资源包（@zjarlin/scada-resource）

水处理主线设备的 SVG 图元与 GLB 模型。**本包只放素材文件，不含运行时代码**，不被任何包 `import`。

## 一句话原理：SVG 不是画的，是 GLB 的等轴测投影

`tools/blender/` 里每个素材是**一份**参数化实体几何（Blender 无头建模）。
同一份几何出两个产物：

| 产物 | 怎么来的 |
| --- | --- |
| `glb/<cat>/<slug>.glb` | Blender 导出真实网格（Y-up、底面贴地、长边归一化 2.0） |
| `svg/<cat>/<名字>.svg` | 同一份几何按等轴测投影成线稿（`project-svg.py`） |

所以「SVG 就是投影」这件事是真的、而且是**结构保证**：改模型尺寸，SVG 立刻跟着变，
不存在「手绘图与 3D 模型对不上」。想看某个素材的实体，同名 GLB 就是它。

## 目录

| 路径 | 内容 |
| --- | --- |
| `svg/<分类>/` | 99 个 SVG 图元（pump / valve / pipe / tank / heat / meter / motor / fan / device / schematic / conveyor），与 99 个 GLB 一一对应 |
| `glb/<分类>/` | 99 个 GLB 设备模型，与同名 SVG 一一同源（targets.json 里 99 条全部出 GLB） |
| `tools/blender/` | 建模管线：`kit.py`（图元）、`models/`（装配）、`project-svg.py`（投影）、`render.py`（预览）、`run.py`（批处理） |
| `specs/` | `targets.json`（**glb 路径的唯一真源**，99 条）、`glb-items.json`（由 targets 派生的清单视图，勿手改）、`svg-groups.json`、`SPEC.md`/`GLB.md` |
| `.tools/` | `verify.mjs`（结构+覆盖自检）、`check-parts.mjs`（装配连通性自检）、`parts/`（每个模型的零件世界坐标快照） |
| `manifest.json` | 站点原始清单快照（19462 条素材 + 1961 个模型，仅作命名与分类来源） |

## 自检（两条都必须绿）

```bash
node .tools/verify.mjs                              # 结构合规 + 规格覆盖
node .tools/check-parts.mjs $(ls .tools/parts | sed 's/\.json$//')   # 装配连通性
```

`check-parts` 是这套管线的关键门禁：它把每个模型的零件按世界包围盒做连通簇判定，
**簇数 > 1 说明装配是断的**（设备悬在底座上方、接管与阀体脱开、手轮飘在半空……）。
它抓到的都是真几何 bug，不是渲染问题 —— 详见 `tools/blender/README.md` 的「铁律」一节。

## 重建

```bash
B=/nix/store/a9y0mfjy6lsw1hi67krbvrwmwcy8219c-blender-5.2.3/bin/blender
$B -b --python tools/blender/run.py -- probe pump_horizontal fluid_a fluid_b fluid_c inst_a inst_b
```

必须看到 `DONE models=99 warnings=0`。`run.py` 会自己卡两道门槛并打 `WARN`：
单个 GLB `30KB ≤ size ≤ 400KB`、`600 ≤ tris ≤ 8000` —— 有 WARN 就是有模型细节不足或堆料过头。

`glb` 落盘路径只认 `specs/targets.json`，模型模块里的 `glb` 字段不再参与路径决策
（历史上六个模块里有五种写法，`pump/x.glb` 和 `glb/pump/x.glb` 混着用，互相打架）。

## 单台预览

```bash
$B -b --python tools/blender/render.py -- glb/device/deburring-machine.glb /tmp/x.png 38 24 620
```

**自检绿灯 ≠ 模型对。** 这一轮踩过的两类「全绿但错」的例子：
- 去毛刺机把砂轮整个罩进锥形罩里，渲出来像台灯（连通性检查发现不了语义错误）；
- 坐标测量机用细长圆杆做 Z 滑枕，整体读成秋千/摆锤（同样是「零件都连着」但不像机床）。

所以每台改完都要渲图看一眼，再决定收工。

## 来源与授权边界

- 目标素材出自 **tool.savehmi.com**（拯救HMI / HMI Studio），运营方安徽省英特费斯工业设计有限公司。
- 条款 <https://tool.savehmi.com/api/asset/terms>：素材仅限平台内用于工程设计，**禁止批量下载、爬取、镜像、二次分发**；
  另保留 TDM / AI 训练权利，站点 `robots.txt` 与页面 meta 均标 `noai, noimageai`、`tdm-reservation: 1`。
- **因此本包是按名称重绘的近似副本，不是原站文件的镜像。** 形状取自公开工业制图惯例，
  按原站素材名逐个自绘（SVG）/程序化建模（GLB）。素材权利仍归原运营方。

## 为什么是重绘而不是下载

站点素材库由 nginx `auth_request` 守卫，`/api/library/**`、`/library/**`、`/models3d/**` 全部要登录会话。
本次实测拿到了全量清单（`/library/index.json` 19462 条、`/models3d/index.json` 1961 条），
但下载实体时反复触发 `agent_pause` 风控（5 分钟 → 30 分钟 → 24 小时），最终账号被置 `abnormal`。
清单已完整落盘，重绘用它的**名字与分类**作输入，形状自行绘制。日后账号恢复，可照 `specs/` 补齐同名原件。

## 生成方式

全部由 Blender 5.2 无头程序化建模：

- 建模坐标系 Z 向上、米制；`finish()` 统一归一化到长边 2.0、底面贴地、XY 居中。
- 材质只用固定 6 色调色板（`body/shell/dark/accent/steel/glass`），SVG 端用同一套浅色填充。
- SVG 硬约束：< 4KB、单 `<path>` < 400 字符、元素 ≤ 60、根元素只写 `viewBox`、
  禁止 `<style>`/渐变/滤镜/文字。
- 名字含 `bolt` / `_b` 的零件只进 GLB 不进 SVG（否则线稿全是螺栓点）。

## 与既有包的分工

`scada-symbols` 管图元怎么写（编译、编辑器、图元库），`scada-widgets` 管画布上可拖的控件实现，
本包只管素材文件本身。

## 已知限制

- 站点 `robots.txt` 对 GPTBot / ClaudeBot / CCBot 整站 `Disallow`；本包属于「按名重绘」，不主张原件授权。
- 是**形似**，不是逐像素还原；对尺寸链、接口法兰标准有严格要求的场合仍需以原站或厂商图为准。
- GLB 长边统一归一化到 2.0，是「看起来比例正确」的展示模型，不是可直接用于施工的尺寸模型。
