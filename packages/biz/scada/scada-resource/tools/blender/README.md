# Blender 建模管线（scada-resource）

一份参数化实体几何 → **两个产物**：

| 产物 | 生成方式 |
| --- | --- |
| `glb/<cat>/<slug>.glb` | Blender 真实网格，导出即 Y-up、底面 y=0、长边 2.0 |
| `svg/<cat>/<名字>.svg` | **同一份几何的等轴测投影**（不是手绘、不是 SVG 挤出） |

改模型 → SVG 自动跟着变，结构上不可能漂移。

## 目录

```
tools/blender/
  kit.py            图元库：cyl / cone / tube / box / sphere / torus / revolve
                    + pipe / nozzle / flange / bolts
                    + finish()（归一化、平滑、底面归零）+ export()
  models/lib.py     装配件库：电机、蜗壳、阀体、阀盖、手轮、罐体、搅拌、
                    换热器、冷却塔、风机、仪表、输送机、机柜、机器人……
  models/<group>.py 每批一个模块，暴露 MODELS 列表与若干 build 函数
                    （fluid_a 泵阀管 / fluid_b 罐与换热 / fluid_c 三叶泵与安全阀 /
                      inst_a 仪表电机风机 / inst_b 装置与输送 / pump_horizontal 标杆泵）
  run.py            批处理入口（产出 GLB + SVG）
  project-svg.py    等轴测投影器（也可单独跑）
  render.py         预览渲染（Cycles CPU）
```

## 一键构建

```bash
B=/nix/store/a9y0mfjy6lsw1hi67krbvrwmwcy8219c-blender-5.2.3/bin/blender
cd studio/packages/biz/scada/scada-resource
$B -b --python tools/blender/run.py -- probe pump_horizontal fluid_a fluid_b fluid_c inst_a inst_b
```

必须看到 `DONE models=99 warnings=0`。

## 写一个新模型（三步）

```python
# models/fluid_a.py
from kit import Kit
import lib

MODELS = [
    {"id": "pump__chemical-process-pump", "name": "化工流程泵",
     "glb": None,                       # 纯 SVG 图示件就写 None
     "svg": "svg/pump/化工流程泵.svg", "build": "chemical_pump"},
]

def chemical_pump():
    k = Kit("化工流程泵")
    lib.pump_volute(k, (0, 0, 0.55), axis=(1, 0, 0), r=0.42, th=0.36)
    lib.motor(k, (1.15, 0, 0.55), axis=(1, 0, 0), r=0.22, L=0.5)
    lib.skid(k, 2.5, 0.7, z=0.06)
    return k
```

`id` 必须与 `specs/targets.json` 里的 `id` 一字不差（那是唯一映射）。
`svg` 必须与 `targets.json` 里该条的 `svg` 一致。

## 铁律：模型必须是一个连通实体

`node .tools/check-parts.mjs --prefix <cat>__` 会把每个模型的零件按世界包围盒做
连通簇判定，**簇数 > 1 就是模型断了**，退出码非 0。

这条检查抓到过一整批真 bug（不是投影问题，是几何真的悬空）：

| 症状 | 真实原因 |
| --- | --- |
| 泵/电机悬在底板上方 0.2m | `_base_and_feet` 底板顶面 0.16，电机底脚 0.40，中间没东西 |
| 阀门中段与两侧接管之间一圈空缝 | `valve_body` 鼓形只到 ±L/4，接管却从 ±L/2 起 |
| 闸阀手轮浮在半空 | 手轮放到 `z + 1.45r`，阀盖顶面只到 `z + 1.0r` |
| 集尘罩/主轴飘在台面外侧 | 机床坐标系没跟台面对齐，x 偏出 0.5m |

### 第三类：实心壳体把转子埋死（连通性抓不到）

`check-parts.mjs` 还有一条 `hollowProblems()`，专抓「外壳该中空却写成了实心」：
有 `cyl` 当壳体候选 + 模型里 ≥6 片 box 薄板全部落在该圆柱内 + 薄板群**外缘半径**
≥ 壳体半径 40% 且圆周铺开过半圈 → 报错，提示改用 `tube`。

判据**故意不靠零件名**（离心风机的蜗壳就叫 `fan`，名字里没有 volute），也**故意
不量单片薄板的径向跨度** —— 冷却塔顶风机是 6 片切向桨叶，径向只占 0.05，按单片
厚度卡会直接放行，而那正是要抓的 bug。量「叶轮群外缘半径 + 角度铺开」才对建模
写法不敏感。实测把 `lib.fan_centrifugal` 的 `k.tube` 临时改回 `k.cyl`，立刻报：

```
实心壳体 fan（cyl r=0.726 h=0.554）：32 片叶轮外缘到 0.683（壳体半径 0.726）整个埋在实体内部，应改用 tube
```

**正确做法：先定基准面，再放设备，用 `seat()` 把设备托上去。**

```python
BASE_Z = 0.22                                # 底架顶面
lib.plinth(k, 2.95, 0.74, z_top=BASE_Z, c=(0.42, 0))   # 顶面正好 BASE_Z
lib.pump_volute(k, (0, 0, 0.64), r=0.44, base=BASE_Z)  # 自动补泵脚
lib.motor(k, (1.3, 0, 0.64), r=0.24, L=0.56, base=BASE_Z)  # 自动补底脚支座
lib.seat(k, (x, 0), BASE_Z, bottom_z, w, d)            # 其它件手动托
```

`seat()` 只在 `bottom - z_top >= 0.02` 时生成，且自动插入 30mm 消除视觉缝隙。

### 另一个坑：方块尺寸必须烘进网格

`kit.box()` 用 `o.data.transform(Matrix.Diagonal((sx, sy, sz, 1)))` 把长宽高写进顶点，
**不能**用 `object.scale` 存 —— `finish()` 会把所有对象的 scale 统一改成归一化系数，
存在 scale 上的尺寸会被直接覆盖，于是所有方块退化成等边立方体。
这个 bug 只在 GLB 里看得见（SVG 按 `parts` 记录的 `size` 投影，反而还是对的），
表现是渲染图里一块块黑色方盒、设备完全没有形状。

## 构建可复现：`finish()` 会做一次网格规范化

`blender -b` 每起一个进程，`bpy.ops.mesh.primitive_uv_sphere_add` 和
`bmesh.ops.remove_doubles`（`revolve()` 焊极点）产出的**顶点坐标是一样的**，
但**面的排列顺序、每个面的环起点每次都不一样** —— Blender 内部按指针哈希序遍历，
跟 `PYTHONHASHSEED` 无关，从外面改不了。

glTF 导出器按面顺序逐角分裂顶点，于是顶点顺序 → 索引缓冲 → accessor 表整条链跟着漂，
同一份源码两次构建得到两个不同的 GLB。实测：**99 个里有 32 个字节不同，两个连文件长度都变**
（`glb/device/nitrogen-generator.glb` 165732 → 170480）。SVG 和 `parts/*.json` 反而是稳的，
因为它们按 `parts` 记录的数据投影，不经过网格。

顺带还发现一个更隐蔽的：**`shade_auto_smooth` 的顶点法线也不确定**。
它按面顺序累加相邻面的法线，面顺序一变，浮点求和顺序就变。同一台罐体连跑三次，
顶点法线得到三个不同哈希。所以「只把 GLB 存进仓库、不修工具链」这条路是走不通的：
这份仓库里的 GLB 本来就重建不出来（实测 HEAD 里的 `horizontal-magnetic-drive-pump.glb`
用当时的源码重建，渲染差 6402 个通道、峰值 152/255 —— 是个陈旧产物）。

修法在 `Kit._canonical()`，`finish()` 对每个对象调一次，纯重排：

1. 顶点原样建回（本来确定）；
2. 每个面的环起点旋到最小顶点下标（保持绕向）；
3. 面按规范化后的顶点元组排序 → 面顺序与环起点都固定；
4. UV 跟着环一起旋（不旋的话 UV 仍会漂）。

排完之后**再**调 `shade_auto_smooth`，于是法线也跟着确定（实测三次全同）。

结果是 POSITION 与 NORMAL 与改动前**逐字节相同**，只有索引顺序不同；渲染实测差异
只在噪声级（99 个模型里 88 个 max≤3/255，其余是四边形切对角线的平局选择，
皱褶能量差 -0.03%、面积差 1.6e-15）。

### 两个不要做的事

- **不要自己三角化。** 试过在 `_canonical()` 里加
  `bmesh.ops.triangulate(quad_method=...)`，逐字节确实更"确定"，但**渲染真的变差**：
  非平面四边形（圆柱侧面、球面、回转体）沿哪条对角线切是有优劣的，固定成扇形会把
  相当一部分切在较差的那条上（`SHORT_EDGE` 实测 342 个网格皱褶变大、39 个变小）。
  **导出器按几何自己选对角线，规则是稳定的**，交回给它。
- **不要用 `PYTHONHASHSEED` 之类去"修"。** 无头 Blender 的遍历序与 Python 哈希无关，
  加了也没用（试过）。
- **不要为了"确定"去改着色。** 试过按 `calc_face_angle` 自己标锐边，结果 11 个网格的
  法线跟原版不一致（最大偏差 1.8e-6，肉眼看不出，但没必要动）。

### 门槛：`specs/glb-sha256.json`

```bash
node .tools/hash-glb.mjs          # 重建 GLB 之后重新生成清单
node .tools/hash-glb.mjs --check  # 只比对（verify.mjs 里也查这一条）
```

清单跟着 GLB 一起提交，`verify.mjs` 拿它当门槛：任何一处非确定性、或改了模型忘记
重建，都会立刻红。**改完模型必须 `hash` 一次再提交**，否则 `verify` 会报字节不符。

### 验收确定性的方法

```bash
# 连跑两遍，逐字节比对（正确输出：diffcount=0）
$B -b --python tools/blender/run.py -- probe pump_horizontal fluid_a fluid_b fluid_c inst_a inst_b
rsync -a --delete glb/ /tmp/run1/
$B -b --python tools/blender/run.py -- probe pump_horizontal fluid_a fluid_b fluid_c inst_a inst_b
for f in $(cd /tmp/run1 && ls */*.glb); do cmp -s "/tmp/run1/$f" "glb/$f" || echo "DIFF $f"; done
```

只比文件后缀没用，要比**几何**。GLB 层面的等价判定用不变量：
顶点位置多重集合、顶点数、三角面数、表面积、体积、包围盒 —— 这六项全等
才算「重排没有改几何」。（三角面集合**不能**用：同一组四点沿不同对角线切，
三角面集合就不同，但那不是几何变了。）

## 硬约束（run.py 会打印 WARN）

1. GLB 30–400KB，三角面 600–8000。**99 条全部要出 GLB**（`specs/targets.json` 里没有
   `glb: null` 的条目）；`glb` 落盘路径只认 `targets.json`，模块里的 `glb` 字段不再决定路径。
2. SVG < 4KB、单 `<path>` < 400 字符、元素 ≤ 60（投影器自动回收）。
3. Y 轴向上、底面贴地、长边归一化 2.0 —— `finish()` 全包，不要自己缩放。
4. 材质只用 `kit.PALETTE` 的六个 key；不要加灯光/相机/动画。

## 预览（必须肉眼确认）

```bash
$B -b --python tools/blender/render.py -- glb/pump/x.glb /tmp/x.png 40 24
```

`40 24` 是方位角/仰角（度）。看图确认「像那台设备」，不像就改尺寸再跑。

### 自检绿灯 ≠ 模型对：五个真实反例

连通性检查只证明「零件互相碰上了」，它证明不了「这台设备长得像它名字」。
下面五台都是连通性全绿但语义错的，记在这里当反面教材：

| 模型 | 渲出来像什么 | 根因 |
| --- | --- | --- |
| 去毛刺机 | 一盏台灯 | 砂轮被锥形集尘罩整个包住，看不见；罩子还挂在悬臂末端 |
| 去毛刺机（第二版） | 砂轮跑到机顶 | 把砂轮塞进实心箱体，而主轴中心 z 高于箱体顶面 —— 差 0.035 就出腔了 |
| 坐标测量机 | 秋千/摆锤 | Z 滑枕用细长圆杆（0.085×0.30），立柱也是细圆杆 |
| 离心风机 ×3 / 离心鼓风机 | 带螺栓的闷筒 | 蜗壳写成 `k.cyl(r, th, c)` 实心圆盘，叶轮整片埋死在实体里 |
| 冷却塔 | 闷筒 + 一根圆柱塞 | 顶部风筒同样写成 `k.cyl`，6 片轴流叶片埋在盘内 |

对应的正确做法：
- **磨削类**：床身做成**前开口**的 C 型（后壁+两侧壁+顶梁），砂轮与工作台都落在腔内；
  防护罩**只包上半圆**，让砂轮下半露出来。砂轮轴向取 Y（盘面朝正前），正面看才是完整圆盘；
  轴向取 X 时正面只能看到薄轮缘，会读成一根弯管。
- **龙门类**：立柱用**方箱截面**（圆细杆会被读成秋千架支腿），Z 滑枕用**短粗方箱**
  而不是细杆，测针要短、尖端离台面留 0.08~0.15 的间隙。
- **任何「筒 / 蜗壳 / 风筒」里要装转子**：外壳一律 `k.tube(ro, ri, h, ...)`，
  **不要用 `k.cyl`**。`cyl` 是实心圆柱，转子会被埋进实体，从所有角度看都是
  一个闷筒；而连通性检查照样全绿。叶轮本身的画法也照真实比例来：

  | 部位 | 比例 |
  | --- | --- |
  | 轮毂 | `r * 0.12 ~ 0.16`，沿轴贯穿内腔 |
  | 叶尖 | `r_in - r * 0.03`（`r_in = r - 壁厚`），端面顶到进气法兰背面 |
  | 叶片数（离心） | **32 片**，窄、密、后向倾斜 20° |
  | 叶片厚 | `0.40 × 2π·r_mid / n`，留出可见缝隙 |
  | 进气法兰内径 | 接近叶轮外径（风从整个叶轮面轴向进入）；`flange()` 固定内径 `r*0.55` 会挡住叶轮，风筒类直接手写 `tube` |

  踩过的两版错误：32→18 片宽径向板会被读成「三脚架撑杆」；叶片数够但径向
  尺寸放进局部 Y 再绕轴旋转时，按局部 `size[0]` 量阈值的门禁会漏判。

## 命名约定（影响投影密度）

只有**螺栓**不进 SVG（投影会糊），但保留在 GLB。判据是精确的：
名字匹配 `_b<数字>$`（`kit.flange()` / `nozzle()` / `bolts()` 统一按
`<父名>_b<i>` 命名），或名字里含 `bolt` 字样。

### 不要写成子串匹配 `"_b"`

这里踩过一个把 38 个模型画残的坑。过滤原来是
`skip=("_b", "bolt")` + `any(t in name for t in skip)` —— 子串匹配，于是这些
**真实零件**被当成螺栓一起删了：

| 零件名 | 被误判的原因 | 后果 |
| --- | --- | --- |
| `cab_base` / `cab_btm` | 含 `_b`（**b**ase / **b**tm） | 「储罐控制柜机组」的机柜整件消失 |
| `fan_base` / `fan_back` / `outlet_box` | `_b` | 离心风机底座与后盖消失 |
| `bv_ball` | `_b` | 球阀的球体消失 |
| `motor_body` / `tbox_body` / `chamber_cap_b` | `_b` | 电机机身、接线盒、液位计腔体消失 |
| `fan_blade*` / `afan_bl*` / `fan1_bl*` | **b**lade | **所有风机与冷却塔的叶片不进线稿** |

合计 122 个零件、38 个模型。而 SVG 的 viewBox / 元素数 / 体积**全部合规**，
`verify.mjs` 的结构检查一条都报不出来 —— 线稿看着「格式对」，设备却没画全。
坏得最明显的是「储罐控制柜机组」：罐体、机柜、泵全被删掉，只剩两根型材和几个
吊环，渲染出来像一堆散件。

现在 `verify.mjs` 会直接读 `project-svg.py` 的判据，一旦退回子串匹配就红：

```
project-svg.py 仍在使用子串匹配 "_b" 过滤，会误删 base/ball/body/blade 等真实零件
```

**另外**：`max_elems` 的名额分配也别让 `cap`（圆柱端面椭圆）无限占。
一台多圆柱设备能有 55 个 `cap`，48 个名额会被端面占满，画出来是一堆椭圆、
没有筒身（「卧式蒸汽发生器」就是这样，还会把 SVG 顶到 4KB 上限）。现在
`swept` 无条件保留、`cap` 最多占一半名额，4KB 裁剪也会在必要时退让 `cap`。
