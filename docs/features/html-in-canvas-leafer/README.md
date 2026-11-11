# HTML-in-Canvas × Leafer：共存规则

**负责人**：画布
**范围**：`studio/packages/common/canvas-kernel/src/core/CanvasSurface.vue`、将来新增的 `HtmlInCanvasLayer.vue`。
**不涉及**：平台版本门槛（`../html-in-canvas-platform/`）。

## 一句话结论

Leafer 的 `app.on('render.after')` 是**唯一正确挂载点**；在任何其它时机画 DOM 都会被 Leafer 覆盖。
坐标必须乘 `dpr`（Leafer 会复用传入的 canvas 并把 `width/height` 设为 `dpr × css`）。

## 三种接入形态（按侵入度递增）

| 形态 | 做法 | 代价 |
|---|---|---|
| A. 叠加层 | 主画布不动；新建一个 `pointer-events:none` 的 drawable canvas 叠在上面 | 需要自己对齐 viewport 变换；z 序由 DOM 层叠决定 |
| B. 主画布内嵌 | 给 Leafer 的 view canvas 加 `content="drawable"`，DOM 层放进 canvas | 与 Leafer 自己的重绘竞争，必须 render.after；命中要仲裁 |
| C. 外壳包裹 | 用 canvas-ui 那种 `<Liquid><你的页面/></Liquid>` 包住整块 | 会把整块（含 Leafer canvas）当纹理读，性能与正确性未知 |

**当前建议**：先做 A（最小侵入、可回退），B 作为需要「DOM 图元跟画布一起缩放/旋转」时的方案。

## 验收命令

```bash
# 形态 A 的可行性原型（Chrome 157，已跑通）
open -n -a "Google Chrome" --args --user-data-dir=/tmp/hic/ov/prof file:///tmp/hic/ov/
# 混绘性能（200 Rect + 800 DOM @120fps）
open -n -a "Google Chrome" --args --user-data-dir=/tmp/hic/mix/prof file:///tmp/hic/mix/
```

## 明确不做

- 不给 DOM 图元加 CSS `transform` 来模拟画布缩放（像素不跟随，命中区却跟随 → 视觉与命中分离）。
- 不在 rAF 里直接画（会被 Leafer 擦掉）。
