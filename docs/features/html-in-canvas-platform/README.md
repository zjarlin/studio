# HTML-in-Canvas：平台与版本矩阵

**负责人**：后端 + 桌面壳
**范围**：`studio/packages/common/cli/templates/desktop/package.json`（Electron 版本）、发布侧 CSP 与构建开关。
**不涉及**：画布合成逻辑（见 `../html-in-canvas-leafer/`）、命中测试（`../html-in-canvas-hittest/`）。

## 一句话结论

Chrome 157 起默认可用；Electron 要 **45 + `enable-experimental-web-platform-features`** 才有完整几何同步，
历史测试中的 **46.0.0-alpha.9 默认可用**。`44.4.5` 的原生路径即使加 flag 也只有绘制而无完整命中；当前 ComponentLayer 会回退到普通 DOM，桌面升级仍是待办。

本次产品切片在 Linux/Xvfb、Chrome for Testing **157.0.8103.78** 验收，DPR 1/1.5/2，无实验特性 flag。探测三项 API，并在绘制异常或 paint 超时后回退；不按版本号硬编码。证据见 [完成切片](../../finished/html-in-canvas-component-layer/README.md)。Electron、其他浏览器和移动端本轮未复测。

## 验收命令

```bash
# 版本矩阵复现（本机 /tmp 下的三个 Electron 已装好）
cd /tmp/hice/e46 && ./node_modules/electron/dist/Electron.app/Contents/MacOS/Electron /tmp/cuiprobe/run6.cjs
cd /tmp/hice/e44 && ./node_modules/electron/dist/Electron.app/Contents/MacOS/Electron /tmp/cuiprobe/run6.cjs --flag

# 当前项目锁的版本
grep '"electron"' studio/packages/common/cli/templates/desktop/package.json
```

## 明确不做

- 不依赖 origin trial 令牌（内部系统无公网域名，且 157+ 本来就不需要）。
- Android 未验收，不承诺可用；本实现不按 UA 猜测能力，需保守时宿主指定 `renderer="dom"`。
