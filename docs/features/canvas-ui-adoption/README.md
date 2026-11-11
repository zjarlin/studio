# 引入 canvas-ui（DavidHDev/canvas-ui）

**负责人**：前端
**范围**：`ui/src/` 下的落地位置、引入范围、许可证与降级策略。
**不涉及**：canvas-kernel 的渲染底座（那是 `../html-in-canvas-leafer/`）。

## 一句话结论

它是**copy-in 源码**（shadcn registry），不是 npm 依赖；**框架无关**，Vue 版目标 Vue 3.5，与我们的 3.5.12 匹配；
**零依赖**（Liquid 单文件 1289 行，流体求解器全内联，不引 three）。

**最有价值的不是组件本身，而是它的工程范式**：能力探测 → 不可用自动降级 → 内容仍是真 DOM。

## 三个必须知道的坑（都已实测）

1. **探测太浅**：`supportsHtmlInCanvas()` 只查 `drawElementImage` + `requestPaint`。
   Electron 44.4.5 加 flag 时这两项都存在，于是被判为「可用」，但几何不同步（能画不能点）。
2. **原生分支必须给高度**：模板里外层 div 只有 `position:relative`，没有 height。
   原生（drawable）分支下不给高度 → canvas 高 0/1px、content 0×0 → 全白。
   但**降级分支不需要**：DOM 会自己撑开（实测 420×46，按钮可见可点）。
3. **模板硬编码 `layoutsubtree="true"`**：新版浏览器走 `content="drawable"` 时，这个属性是残留。
   实测不冲突（两代属性共存时以 `content` 为准），但升级组件时要留意。

## 许可证

MIT **+ Commons Clause**：可用于商业产品，但**不得单独销售/再分发组件本身**（含「移植版」）。
内部系统使用没问题；**不得**把 `components/canvasui/` 作为独立包发布或对外售卖。

## 验收命令

```bash
# 拉取 Vue 版注册表条目（不落仓库，只看内容）
curl -sS https://canvasui.dev/r/liquid-vue.json | python3 -m json.tool | head -20
curl -sS https://canvasui.dev/r/liquid-vue-webgpu.json -o /tmp/r_liquid-vue-webgpu.json

# 我已在 /tmp 用真组件跑通端到端（Electron 46）
cd /tmp/hice/e46 && ./node_modules/electron/dist/Electron.app/Contents/MacOS/Electron /tmp/cuilive/runm.cjs
```

## 明确不做

- 不一次性引 35 个组件。先引 **1 个**（推荐 `Ripple` 或 `Liquid`）验证整条链路。
- 不把整块大屏包进外壳（虽然实测 120fps，但语义上会把整页当纹理）。
- 不放进 `studio/packages/common/canvas-kernel`（渲染底座不该带视觉组件）。
