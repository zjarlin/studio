# HTML-in-Canvas：绘制预算与脏区

**负责人**：画布
**范围**：`render.after` 里每帧的绘制成本、是否需要脏区裁剪。

## 一句话结论

瓶颈是**元素的视觉复杂度**，不是 DOM 数量。实测 200 个 Leafer 图元动画 + **800 个** DOM 图元混绘
仍是 120fps（≈48000 draws/s）。纯 DOM 绘制时 1000 个才掉到 31.7fps。

**所以脏区裁剪不是当前的必要项**，先做「别把整页包进去」这种粗粒度控制。

## 已经量过的数

| 场景 | 结果 |
|---|---|
| 纯 `drawElementImage`，200 个 | 120fps |
| 同上 500 个 | 52.5fps |
| 同上 1000 个 | 31.7fps |
| Leafer 200 Rect 动画 + 800 DOM（render.after） | 120fps |
| 同上 800 个时的 draw 速率 | 48000 draws/s |

## 验收命令

```bash
open -n -a "Google Chrome" --args --user-data-dir=/tmp/hic/mix/prof file:///tmp/hic/mix/
```

## 明确不做

- 不做逐元素脏区（当前收益为负）。
- 不做离屏缓存图层（`toDataURL` 好用，但缩放后要重新光栅化，缓存键很难写对）。
