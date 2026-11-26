# 素材自绘规范（scada-resource）

## 你要做什么

按 `specs/svg-groups.json` 里给你那一组的名字，**逐个手写 SVG 文件**。名字就是目标物：
「卧式离心泵」就画一台能认出来的卧式离心泵侧视轮廓，不能是通用方块。

## 落盘位置

`svg/<磁盘目录>/<名字清洗后>.svg`，磁盘目录由分类名映射：

| cat | 磁盘目录 |
| --- | --- |
| pump | `svg/pump/` |
| valve | `svg/valve/` |
| pipe | `svg/pipe/` |
| tank | `svg/tank/` |
| meter | `svg/meter/` |
| heat | `svg/heat/` |
| motor | `svg/motor/` |
| fan | `svg/fan/` |
| device | `svg/device/` |
| schematic | `svg/schematic/` |

文件名：名字原样保留，只做三步替换 —— `·` → `-`、空格 → `-`、去掉结尾的 ` (1)` 这类序号。中文保留。
例：`90°弯头·短半径` → `90°弯头-短半径.svg`；`手动闸阀 (1)` → `手动闸阀.svg`。
**副标题是区分同族件的关键**（短半径/长半径、符号/实体、检视窗），不能丢。

## SVG 硬性要求

1. 根元素必须带 `viewBox`（`0 0 W H`），**不写 width/height**，让使用方自己缩放。
2. 必须含 `<svg` 字样（门禁按此判据）。
3. **纯几何**：`path` / `rect` / `circle` / `ellipse` / `line` / `polyline` / `polygon`。
   1 个图形里不超过 60 个元素，单个 `<path>` 的 `d` 不超过 400 字符。
4. 统一视觉：`stroke="#33475b"`、`stroke-width="1.6"`、`fill` 用浅色（`#eef3f8` / `#dbe6f0` / `#f7fafc`）
   或 `none`，`stroke-linejoin="round"`、`stroke-linecap="round"`。允许最多一个强调色 `#4d8d9d`（流体/指示）。
5. **横平竖直 + 圆角**为主，工业制图感；不要手绘抖动、不要渐变、不要滤镜、不要 `<style>`、不要文字标注。
6. 图形占满 viewBox 约 85%，四周留白均匀；坐标落在整数或 .5。
7. UTF-8、无 BOM、LF 换行、文件末尾一个换行。单文件 < 4KB。

## 每个名字都必须像它自己

按名字的关键词决定画法，不要互相套模板：
- 「卧式」横放主体 + 底座；「立式」竖高主体；
- 「离心」画蜗壳 + 出口切线；「轴流」画筒体 + 叶片环；
- 「三通」画 T 形分叉；「弯头」画对应角度的管子转折；
- 「球阀」画球体 + 手柄；「闸阀」画阀体 + 阀杆 + 手轮；
- 「储罐」画罐体 + 封头 + 支腿/鞍座；「换热器」画管壳 + 两端管板 + 接管；
- 「电机」画机体 + 散热筋 + 轴头；「风机」画蜗壳或筒体 + 叶轮；
- 「仪表」画表盘 + 指针或传感器探头；「输送机」画长条机身 + 托辊。

## 目录自检

动手写之前先 `ls` 目标目录，**已存在的同名文件不要覆盖**。

## 完成后必须报告

列出实际写出的文件路径（相对 `scada-resource/`），以及每个文件的一句话形状说明。
写完跑：

```bash
cd /home/zjarlin/projects/water-treatment/studio/packages/biz/scada/scada-resource && \
  find svg -name '*.svg' | wc -l && \
  python3 -c "import glob,xml.etree.ElementTree as E;bad=[f for f in glob.glob('svg/**/*.svg',recursive=True) if not (lambda: (E.parse(f), True))()]" 
```

报告真实命令与输出。
