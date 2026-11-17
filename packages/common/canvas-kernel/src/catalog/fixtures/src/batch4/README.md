# 第四批图元：SVG 源

这里的 `*.json` 是**人写的标准 SVG**，不是落库产物。编译后才变成
`../industrial-symbols-batch4.json` 里的 `parts`，再进种子迁移。

终态（2026-11-18 落库版）：6 组 × 18 = **108 条**，部件合计 **1121**，带 `equipmentType` **72** 条；
合并产物 md5 `950360191ce05c3e353bd94e4f9fabaa`，迁移 `V20261119_010000__seed_industrial_symbols_batch4.sql`
（PG md5 `3218ce45432399fdf2246ea0ac20ba14` / 149836 B，SQLite md5 `d2300345fde70d27ee46df8a7cf0df00` / 149373 B，
Flyway checksum `-836392704`）。改任何一条 SVG 都要重跑上面三步，并重新核这几个值。

```bash
# 单组：编译 + 协议校验 + 出联系表 + 像素验收（EXIT 0 才算过）
node studio/scripts/scada-symbols/compile-symbol-sources.mjs --batch 4 --group machines
# 全批
node studio/scripts/scada-symbols/compile-symbol-sources.mjs --batch 4 --all
# 合并成夹具（按 batch4-plan.json 顺序）
node studio/scripts/scada-symbols/merge-symbol-batch.mjs --batch 4
```

产物：`artifacts/symbols-batch4/<group>.png`（4 列联系表）、`<group>.compiled.json`、`compile-report.json`。

本批各组的部件合计：`machines` 229 / `vessels` 161 / `valves` 142 / `pipes` 132 / `instruments` 195 / `treatment` 262。
着色区间 16.3%（`silent-check-valve`）– 59.1%（`chemical-precipitation-basin`）。

## 文件格式

```json
{
  "batch": "batch4",
  "group": "machines",
  "symbols": [
    {
      "code": "canned-motor-pump",
      "name": "屏蔽泵",
      "category": "machines",
      "equipmentType": "pump",
      "note": "一句话说明画法依据",
      "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 128 128\">…</svg>",
      "ports": [{ "id": "in", "x": 8, "y": 66, "direction": "in", "medium": "process" }],
      "signals": ["running", "discharge-pressure", "alarm"]
    }
  ]
}
```

- `category` 必须等于文件名 `group`，且 ∈ `machines | vessels | valves | pipes | instruments | treatment`。
- `code` 必须 kebab-case（`^[a-z][a-z0-9]*(-[a-z0-9]+)*$`），全库唯一。
- `name` 必须与 `studio/scripts/scada-symbols/batch4-plan.json` 里的名字逐字一致。
- `equipmentType`：`machines | vessels | valves | treatment` **必须有**；`pipes | instruments` **必须没有**。
- `ports` 坐标在 128×128 内（含边界），`direction` ∈ `in | out | both`，`medium` 可选 `process / air / water / steam / sludge / chemical / biogas / permeate / brine / cake / fuel / exhaust / vacuum / drain / sampling` 之类（`^[A-Za-z][A-Za-z0-9_-]{0,63}$`）。
- `signals` 小写标识符，最多 32 个；同类图元保持同一套（如泵 `running/alarm`）。
- `note` 只给人看，**不进夹具**（合并只保留协议字段），改它不需要重跑生成器。

## SVG 硬约束（编译器会拒绝）

1. 根元素 `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">`，**不要**写 `width`/`height`。
2. 只允许 `g rect circle ellipse line path polygon polyline text tspan`。
   **禁止** `use symbol clipPath mask filter pattern style image`、渐变以外 defs、脚本、动画、`on*`、外链。
3. 不要 `style="…"`，不要 `<style>` 块——颜色写元素属性。
4. 只用调色板色：

   | 用途 | 色值 |
   | --- | --- |
   | 主体面 | `#e2e8f0` / `#cbd5e1` |
   | 轮廓线 | `#0f172a` / `#334155` |
   | 次要细节 | `#64748b` / `#94a3b8` |
   | 强调/介质流 | `#38bdf8` |
   | 强调暗部 | `#0e7490` |
   | 警示/热 | `#fbbf24` |

   空心写 `fill="none"`；描边线宽 2–4。
5. 文字用 `<text x y font-size text-anchor="middle">`，≤2 处、≤6 字，字号 10–20。
6. 占满画布：外框长边 ≥64px、短边 ≥24px、着色 6%–90%，**不贴边**（留 ≥2px）。
7. 部件数 3–14 个（编译后 path/text 数量），合并同色路径。

## 画法要求

- 只用**公开工程制图惯例**，画我们自己的一套图形语言；**不得**照着任何第三方素材库、截图或预览页复刻。
- 每个图元一眼能认出：泵有进出管与叶轮/蜗壳，阀有阀体与执行机构，池有液位与进出水，仪表圆圈 + 位号 + 工艺接管。
- 同类要能区分（本批重点）：
  - 泵：屏蔽泵（电机与泵体一体、无轴封）、磁力泵（隔离套 + 内外磁）、柱塞泵（曲轴 + 柱塞腔）、桶泵（插入式长轴）、自吸/排污（大流道叶轮）、隔膜泵（双隔膜 + 气阀）、液下泵（立式长轴 + 液下蜗壳）、泵组（两台并联 + 公共底座）；
  - 风机/压缩机：轴流（叶片 + 筒体）、屋顶风机（蘑菇帽）、高压鼓风机（多级叶轮）、隔膜压缩机（膜头）、爪式（一对爪转子）；
  - 罐体：立式（平/拱顶）、卧式（鞍座）、锥底、三腔（隔板）、棱锥斗、树脂层（分床）；
  - 阀门：球阀按通径与阀座（全通径 / 三通 / 浮动 / 金属密封），闸阀按闸板（双闸板 / 楔式 / 平行滑板），止回按结构（静音 / 升降 / 旋启），蝶阀按驱动（手动 / 气动 / 液动）；
  - 风管：方 / 圆 / 软接 / 弯头 / 三通 / 变径 / 调节阀 / 防火阀；
  - 仪表：表体形状（方表 / 圆表 / 盘装 / 现场）+ 一次元件（孔板 / 涡街 / 电磁 / 超声 / 电极）+ 位号牌。
