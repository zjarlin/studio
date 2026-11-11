# HTML-in-Canvas：命中测试、事件仲裁与可编辑控件

**负责人**：画布
**范围**：指针事件路由、`elementFromPoint`、Leafer 选择器交互。
**核心问题**：真实鼠标事件会**同时**送到 DOM 和 Leafer，谁赢要显式决定。

## 一句话结论

不是「事件只到 canvas」。实测是**双份派发**：DOM 的 `pointerdown/click` 照常触发，Leafer 也照常收到。
必须用 window capture 阶段仲裁。反过来，`pointer-events:none` 会让 Leafer 完全收不到事件。

## 已实测的两个坑

1. **几何同步分代际**：Chromium 152（Electron 44）只有像素跟随，`elementFromPoint` 与 `rect` 不跟随；
   156+ 才完整。这是「能不能用」的分界线。
2. **`sandbox="allow-scripts"` 的 iframe 一定不出像素**：见 `../html-in-canvas-embedding/`。

## 验收命令

```bash
# 双份派发与仲裁（Electron 46）
cd /tmp/hice/e46 && ./node_modules/electron/dist/Electron.app/Contents/MacOS/Electron /tmp/cuiprobe/run4.cjs
# 输入框/文本域/选区/IME 能否真正工作
cd /tmp/hice/e46 && ./node_modules/electron/dist/Electron.app/Contents/MacOS/Electron /tmp/cuiprobe/runin.cjs
```

## 明确不做

- 不自己做命中测试（浏览器已经给了，按绘制顺序算 z 序）。
- 不让 DOM 图元和 Leafer 图元同时响应同一次点击。
