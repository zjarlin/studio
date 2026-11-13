# HTML-in-Canvas：当前独立叠层性能基线

负责人：画布。范围：真实 `ComponentLayer.vue` 的 20 / 200 / 800 实例、静态 / 响应式 / continuous 三种场景测量与清理；不做核心优化，不设未经实测的生产预算。

2026-11-13 已完成 9/9 场景，原始数据见 [measurements-20261113.json](./measurements-20261113.json)。所有场景都验证 `reason=native`、2000×1280 backing size、实际 Vue 实例数量；卸载后实例与计时器归零、画布断开、paint 与 RAF 计数停止。浏览器 pageerror / console warning / error 均为空。

## 环境与方法

- Chrome 157.0.8103.78；Intel Xeon Silver 4314 @ 2.40 GHz，32 逻辑 CPU、约 98.3 GiB 内存，Linux 6.8.0-147-generic。容器无 CPU / 内存配额限制。
- Playwright 容器 + headful Xvfb，`--disable-gpu`，DPR 2，页面可见；viewport 1100×760，叠层 CSS 1000×640，backing 2000×1280。
- 单元素 22×26 CSS px，纯色底、1px 边框、灯条和一位数字，无阴影/复杂控件；每行 40 个。没有 Leafer 底层动画，测量独立叠层自身。
- static 无更新；reactive 每 100ms 更新全部节点数据；continuous 显式 `continuous=true` 并运行 CSS opacity 动画。
- 每场独立浏览器 context，预热 1000ms，测量约 3000ms。截图在测量结束后、卸载前拍摄，截图和像素回读不进入测量热路径。
- FPS 是 `requestAnimationFrame` 吞吐，不是 GPU 呈现帧率；FPS 分位取约 250ms 非重叠窗口。paint 是 `ComponentLayer.paintCount` 增量，不是逐元素 draw 次数。
- 使用 Vite 开发转换，非生产 bundle；核心文件 SHA256、Vue/Vite/Playwright 版本、硬件、loadavg、原始帧间隔均在 JSON 内。最终采样窗口暂停了其他 Agent 的构建/浏览器/迁移任务，普通主机服务继续运行。之前并发负载试跑没有作为本表数据。

## 结果

| 模式 | 实例 | RAF 帧数 | paint 数 | 平均 RAF fps | 窗口 FPS p05 / p50 / p95 | 帧间隔 ms p95 / p99 |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| static | 20 | 180 | 0 | 60.0 | 60.0 / 60.0 / 60.0 | 16.7 / 16.8 |
| static | 200 | 180 | 0 | 60.0 | 60.0 / 60.0 / 60.0 | 16.8 / 16.8 |
| static | 800 | 180 | 0 | 60.0 | 60.0 / 60.0 / 60.0 | 16.8 / 16.8 |
| reactive | 20 | 180 | 30 | 60.0 | 60.0 / 60.0 / 60.0 | 16.7 / 16.8 |
| reactive | 200 | 180 | 30 | 60.0 | 60.0 / 60.0 / 60.0 | 16.7 / 16.8 |
| reactive | 800 | 149 | 30 | 49.7 | 45.9 / 48.8 / 52.0 | 33.4 / 33.4 |
| continuous | 20 | 180 | 180 | 59.9 | 60.0 / 60.0 / 60.0 | 16.7 / 16.8 |
| continuous | 200 | 180 | 180 | 60.0 | 60.0 / 60.0 / 60.0 | 16.7 / 16.8 |
| continuous | 800 | 107 | 107 | 35.4 | 32.0 / 36.0 / 36.0 | 33.4 / 33.5 |

静态三档都没有轮询 paint。20/200 简单元素的动态场景约 60 RAF fps；800 个时，10Hz 全量数据更新约 49.7、continuous 约 35.4 RAF fps。这说明当前软件绘制环境中的全量更新/持续绘制成本随数量增长，不支持“数量不影响成本”的旧结论。

这是单环境、单视觉复杂度、短采样基线，不是通用容量 SLA。不能与旧 `/tmp/hic` 的 render.after 共享主画布原型直接比较，更不能据此声称真实 GPU 上 800 个必然达到或达不到某个预算。JS heap 快照只作上下文，不代表浏览器总内存/泄漏测量；未据此引入脏区或离屏缓存。

## 验收命令

在已安装依赖的隔离宿主 `ui/` 目录、有显示服务的 182 上执行：

```bash
CHROME_EXECUTABLE=/browser/chrome-linux64/chrome node scripts/verify-html-in-canvas-performance.mjs
```

无显示服务时先启动独立 Xvfb 并设置 DISPLAY。实际本轮容器内入口为：

```bash
Xvfb :101 -screen 0 1280x1024x24 -nolisten tcp >/tmp/perf-xvfb.log 2>&1 &
export DISPLAY=:101
node scripts/verify-html-in-canvas-performance.mjs
```

环境变量 `HTML_CANVAS_PERF_ARTIFACTS` 指定独立输出目录，`HTML_CANVAS_PERF_LOAD` 明确当前并发负载条件；默认标为未控制负载。脚本退出后关闭浏览器与 Vite，不修改画布核心、生产服务或数据库。

证据：182 `/opt/feature-template-20261113/logs/component-layer-performance-final.log`；截图与完整 JSON 在 `/opt/feature-template-20261113/ui/artifacts/html-in-canvas-performance-final/`。图像逐场保存，已视觉核对 continuous-800 的实际网格。

## 后续优化边界

若要容量承诺，先在目标硬件的生产产物、真实控件视觉和多个重复窗口测量；若要引入脏区，另开实现范围并覆盖增删、旋转缩放、z序、外部样式和关闭优化对照。当前交付仅完成测量，不把这些潜在优化伪装成已实现。

本主题继续保留活动状态：原有复杂视觉、整页外壳成本、脏区触发条件与回读不得进入热路径的契约见 `performance.feature` 的 P4。本轮9场基线不替代这些要求，也不将原规格缩减为已通过的测量脚本。
