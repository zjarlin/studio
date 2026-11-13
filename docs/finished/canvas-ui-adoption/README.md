# canvas-ui 单组件采纳决策

**负责人**：前端。
**范围**：上游 Ripple Vue 单组件与当前 ComponentLayer 的真实渲染、交互、降级和许可证评估。
**不涉及**：修改渲染底座、宿主业务 UI、依赖或锁文件；批量引入组件；发布第三方组件包。

## 决策：当前不采纳

2026-11-13 在 182 隔离前端快照中，使用 Chrome **157.0.8103.78**、真实 `ComponentLayer.vue`
和未修改的上游 Ripple Vue 组件验证：自动选择 `native` 后组件区域呈纯黑块，绿色像素覆盖率 **0**；
底层 DOM 的按钮和输入仍能更新，说明「交互成功」不能证明用户看得到内容。
关掉能力接口并禁用 GPU 后，`unsupported` 真 DOM 分支绿色覆盖率 **1**，按钮和输入可用。

因此不将该候选放入产品，也不迁入 `common` 或发布包。保留隔离探针供上游/浏览器变更后复验。
不为此次视觉组件接入修改 canvas-kernel，不用旧 Electron 实验代替当前产品组合证据。
本结论针对当前 Chrome/Xvfb/SwiftShader 组合，不推断所有 GPU 和浏览器必然失败。

## 来源、固定版本与许可

上游提供了 Ripple Vue，无需扩大到 Liquid 或其他组件。2026-11-13 下载内容：

| 项 | 来源/值 |
|---|---|
| Registry | `https://canvasui.dev/r/ripple-vue.json`，23,010 字节 |
| Registry SHA-256 | `e8fba0af5e156dbfc4db6f7db100354c0b220d4b32788e6f0f7708aa5bdd5bef` |
| 组件 | `components/canvasui/Ripple.vue`，21,588 UTF-8 字节，registry dependencies/devDependencies 均为空 |
| 组件 SHA-256 | `40b059ef118ed1a82eb4cdd530aeeb71d33ffd658c86432300cb7da299ee40a6` |
| 许可证 | `https://raw.githubusercontent.com/DavidHDev/canvas-ui/main/LICENSE.md` |
| 许可证 SHA-256 | `2a9a221a47f581d7984ca3a568e38fb17d5b6e43164db3f3482b4767c8e8e5b3` |

固定源码摘要而非假设注册表有不可变 semver；验收脚本加载前强制校验摘要，漂移直接失败。
上游文件只下载到 182 `/opt/feature-progress-backend-20261113/canvas-ui-upstream`，没有入仓。
许可证原文为 MIT + Commons Clause，允许作为应用/网站/产品组成部分使用，要求保留声明，
并明确禁止单独、打包或移植后销售、再许可或再分发组件本身。不要把它称作无附加条件的 MIT。

## 真实验收结果

| 证据 | 自动原生分支 | 接口缺失 + 禁 GPU |
|---|---|---|
| ComponentLayer renderer reason | native | unsupported |
| 绿色 bbox 覆盖率 | 0，失败 | 1，通过 |
| 错误颜色负样本 | 0，正确拒绝 | 0，正确拒绝 |
| locator 真实点击/输入 | count=1，text=verified input | count=1，text=verified input |
| 卸载后组件与画布 | 0 | 0 |
| 页面运行异常 | 0 | 0 |

每个候选显式固定 320×200 高度；原生黑块不是无高度造成的零尺寸问题。
像素按组件内部固定 bbox 整区采样，截图在卸载前拍摄；另保存卸载后的截图。
能力缺失通过启动前删除 `drawElementImage`、`requestPaint`、`updateElementGeometry` 并禁 GPU 注入，
不是在已失败页面手工换一张成功截图。负样本用错误颜色重复同一判据并要求抛出断言错误。

原生视觉门禁已失败，故本次不发布生产 FPS 或打包体积收益结论；产品引入增量为 0，
21,588 字节仅是候选源码大小，不是压缩后的 bundle 增量。此处记录的是 Playwright 验收，非 agent-browser 验收。

## 验收命令

182 已有依赖、Chrome 和 Playwright 镜像；不安装或升级依赖。上游临时目录须已有上述摘要对应的 `Ripple.vue`。
在 182 执行这条单独浏览器命令，当前**预期退出 1**，表示原生可见性门禁确实阻止采纳，不能改成假绿：

```bash
docker run --rm --name canvas-ui-adoption-probe \
  -v /opt/feature-progress-20261113:/work \
  -v /tmp/html-in-canvas-feature-01a1cdfb/browser:/browser:ro \
  -v /opt/feature-progress-backend-20261113/canvas-ui-upstream:/upstream:ro \
  -w /work/ui -e CHROME_EXECUTABLE=/browser/chrome-linux64/chrome \
  mcr.microsoft.com/playwright:v1.62.0-noble bash -c \
  'Xvfb :101 -screen 0 1280x1024x24 -nolisten tcp >/tmp/xvfb.log 2>&1 & export DISPLAY=:101; node scripts/verify-canvas-ui-adoption.mjs'
```

证据位于 182：

- `/opt/feature-progress-backend-20261113/canvas-ui-browser-final.log`：11 PASS、1 FAIL（原生像素）。
- `/opt/feature-progress-20261113/ui/artifacts/canvas-ui-adoption/results.json`：版本、源码摘要、分支、断言与覆盖率。
- 同目录 `native-candidate.png`、`unsupported-dom.png`：人工查看，分别为纯黑候选块与完整绿色可交互卡片。
- 同目录 `native-candidate-destroyed.png`、`unsupported-dom-destroyed.png`：卸载后的空场景。

浏览器由 finally 关闭，Vite 服务关闭，容器 `--rm` 清理。只保留证据和临时只读上游下载，
未接触生产服务、未向业务目录复制上游源码。主流程独立读取日志、许可原文并目检原生黑块和DOM对照截图，2026-11-13归档这次“不采纳”决策。归档不表示组件原生验收通过。
