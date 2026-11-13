# HTML-in-Canvas：平台与版本矩阵

**负责人**：后端与桌面壳。**范围**：平台能力探测、当前桌面模板兼容性、升级依据与打包CSP。**不涉及**：修改画布合成、自动升级桌面模板或部署；原生桌面发布验收继续由同目录 `platform.feature` 维护。

2026-11-13 用当前 ComponentLayer 与真实 Electron 复测：桌面模板 **44.4.5 保持不变**；默认和实验 flag 均安全回退 DOM，46.0.0-alpha.9 默认走 native。三组像素、输入、点击、几何命中和卸载断言全部通过。

| Electron | Chromium | 实验 flag | draw / paint / geometry | 当前渲染路径 |
| --- | --- | --- | --- | --- |
| 44.4.5 | 152.0.7977.130 | 无 | 否 / 否 / 否 | DOM（unsupported） |
| 44.4.5 | 152.0.7977.130 | enable-experimental-web-platform-features | 是 / 是 / 否 | DOM（unsupported） |
| 46.0.0-alpha.9 | 159.0.8153.0 | 无 | 是 / 是 / 是 | native |

环境：182 独立目录 `/opt/feature-template-20261113`，Linux x64、可见 BrowserWindow、Xvfb、DPR 1、关闭 GPU、root no-sandbox；这是功能证据，不是桌面生产性能或 macOS 发布验收。Vue 夹具直接复用当前 `ui/scripts/html-in-canvas/Probe.vue`，实际 ComponentLayer、Leafer + editor 2.3.1；依赖单例由 Vite dedupe 收口。Electron npm 包安装后还须执行其 install.js 下载二进制，不能只看 npm 包版本。

每组均断言：探测三项 API；初始与 viewport 变换后区域颜色覆盖率（本次均 100%）；真实 fill/click 的 request payload；HTML 交互不泄漏给底层；elementFromPoint 命中变换后按钮、旧坐标不命中；同一组件实例和输入值保留；destroy 后实例/定时器/paint/DOM 完整释放。三组 renderer errors 均为空；开发夹具出现 Electron 缺少 CSP 警告，记录在原始 JSON，不能视为打包安全验收。

证据：[matrix-20261113.json](./matrix-20261113.json)（实际版本、能力、事件序列、区域采样、生命周期与源码 SHA256）。远端截图在 `ui/artifacts/html-in-canvas-electron/*-rendered.png` 与 `*-destroyed.png`，日志 `logs/electron-matrix-4.log`。

## 验收命令

在构建机安装一致的 Leafer 2.3.1 依赖、Playwright 与两个 Electron 二进制后，从 ui 执行：

```bash
ELECTRON_TEMPLATE_EXECUTABLE=/path/to/electron44/dist/electron \
ELECTRON_CANDIDATE_EXECUTABLE=/path/to/electron46/dist/electron \
DISPLAY=:102 node scripts/verify-html-in-canvas-electron.mjs
```

必须是可见窗口和可用 X server。runner 自动启动 Vite，串行运行三组后保存 matrix.json；不要使用 show:false/headless 代替 paint 验证。

Chrome for Testing 157.0.8103.78 在 Linux/Xvfb、DPR 1/1.5/2、无 flag 的当前组件验收见 [完成切片](../../finished/html-in-canvas-component-layer/README.md)。45.3.0 + flag 仅为 2026-11-11 原型历史结果，本轮未复测。Android、其他浏览器、WebGL 特效、打包后的 macOS Electron 尚未验收；46 alpha 不是稳定版升级建议。本轮没有升级桌面模板、没有部署。
