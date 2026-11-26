# HTML-in-Canvas：iframe / srcdoc / 跨源的安全边界

**负责人**：安全
**范围**：`HtmlLiveLayer.vue` 的承载方式决策、不可信内容策略。
**规格**：同目录 [`safety.feature`](./safety.feature)
当前 [ComponentLayer 切片](../html-in-canvas-component-layer/README.md) 只接入构建期注册的可信 Vue 组件，作者 HTML 的现有 iframe 路径保留。

## 一句话结论

历史实验中 `sandbox="allow-scripts"`、srcdoc 与跨源 iframe 无捕获像素；同源且包含 allow-same-origin 的组合见下表。
现有 `HtmlLiveLayer.vue` 用的是 `<iframe sandbox="allow-scripts" srcdoc=…>`——换成 drawable 后**必然空白**。

## 实测矩阵（Electron 46 / Chromium 159，file:// 与 http:// 双环境一致）

| iframe 形态 | 像素 |
|---|---|
| `srcdoc`，无 sandbox | ❌ 透明 |
| `srcdoc` + `sandbox="allow-scripts allow-same-origin"` | ❌ 透明 |
| `src` 同源文件，无 sandbox | ✅ |
| `src` 同源，`sandbox="allow-scripts"` | ❌ 透明 |
| `src` 同源，`sandbox="allow-scripts allow-same-origin"` | ✅ |
| `src` 跨源 / `data:` URL | ❌ 透明 |
| `src` `blob:` URL | ✅ |

**注意 `srcdoc` 这一行**：即使不加 sandbox 也画不出来。所以「把 srcdoc 改成 src=data:」也救不了。

## 验收命令

```bash
cd /tmp/cuiprobe && node srv2.cjs &   # 18787
cd /tmp/hice/e46 && ./node_modules/electron/dist/Electron.app/Contents/MacOS/Electron \
  /tmp/cuiprobe/runhttp.cjs            # PAGE=pc.html
```

## 结论

- **可信组件**：由宿主构建、审查并注册的 Vue 组件可以直接挂载 DOM，与主文档同权限。
- **作者 HTML**：不能因“用户自己写”就移出沙箱；继续已有 iframe 实时预览与静态快照路径。不能实时捕获 iframe 不等于 iframe 自己不能运行。
- **画进 canvas 不是隔离**，不得为获取像素而放宽 sandbox。

## 图片来源白名单：`resourceOrigins`（2026-11-14）

`<iframe sandbox="allow-scripts">` 是不透明源，`localStorage` / `document.cookie` 都不可读，因此沙箱内的 `<img src>` **不能**指回宿主页面地址——即便同主机同端口也算跨源。图上要用「服务端下发的头像/logo」时，只把 `img-src data: blob:` 写进 CSP 会让这些图片静默变成破图。

因此 `htmlLiveDocument` 增加了显式白名单参数 `resourceOrigins`：

- 取值由宿主声明，经 `hostResourceOrigins(appConfig, pageOrigin)` 归一出「页面源 + apiBase 的 origin」，**只保留 http(s)、拒绝内联凭据、去重后排序**；
- 仅放宽 `img-src` 与 `media-src`；`connect-src` 仍是 `'none'`，`script-src` 名单不变——即「能看图，不能自己发请求」；
- `htmlLiveResourceOrigins()` 做二次校验：必须是纯 origin（不带路径/查询/用户信息）、最多 8 条、结果确定排序，越界直接抛错，避免宿主把整条 URL 或 `*` 传进来；
- 需要 `allow-forms` 的编辑器分支与只读分支共用同一份来源清单，不各写一套。

验收：`node --test studio/packages/common/components/canvas-kernel/tests/html-symbol.test.mjs`（44/44）；真实浏览器侧由 `ui/scripts/verify-profile-canvas.mjs` 的「服务端头像经宿主来源白名单在沙箱内真实加载」一项证明——`PROFILE_NEGATIVE_MODE=omit-resource-origins` 时该项准确变红（`file + CSP` 报错），是这条白名单唯一被需要的证据。

## 存储命名空间不能用 `??` 兜空串（2026-11-14）

沙箱文档的 `localStorage` 前缀由「租户 / 文档 / 图元」三段拼成，`htmlStorageNamespace` 对任何一段空串都直接抛错。宿主侧 `getVisitTenantId()` / `getTenantId()` 在未选租户时返回的是 **`''`**，而 `'' ?? 'anonymous'` 仍是 `''`——于是命名空间抛错、被 `liveDocumentFor` 的 `catch` 吞成「该节点没有活体文档」，画面上只剩一个空框，日志里什么都没有。`DrawingCanvas.htmlStorageScope()` 现用 `||` 兜底。

判据：任何「没值就用默认」的兜底，先确认上游返回 `null`/`undefined` 还是空串；对后者 `??` 是无效兜底。

## 不做

- **不为获取像素而放宽 sandbox**：本文已证明「画进 canvas 不是隔离」，作者 HTML 继续走
  iframe 实时预览与静态快照，不改成直接挂 DOM。
- 不把作者 HTML 抬到与可信 Vue 组件同级：可信组件由宿主构建、审查并注册，两者权限模型不同。
- 不接受 `srcdoc` / `data:` / 跨源 iframe 的像素捕获方案：实测矩阵里这三类恒为透明，不留「以后试试」的口子。
- 不在本主题内改画布合成路径或 CSP 之外的运行时行为；合成相关规格归
  [html-in-canvas-runtime](../../features/html-in-canvas-runtime/README.md)、命中测试归
  [html-in-canvas-hittest](../../features/html-in-canvas-hittest/README.md)。

## 归档（2026-11-26）

- **基线提交**：`54b19532`（2026-11-25，本目录最后一次改动；`resourceOrigins` 白名单段落
  与「存储命名空间不能用 `??` 兜空串」两条经验均在该轮之前已写入）。
- **归档判据**：本主题的范围是「`HtmlLiveLayer.vue` 的承载方式**决策**与不可信内容策略」，
  不是实现一个功能。决策已闭环并留下证据：7 行实测矩阵（Electron 46 / Chromium 159，`file://` 与 `http://`
  双环境一致）钉住「`srcdoc` 恒透明、`src` 同源或 `blob:` 才可画」；结论段给出三条硬约束；
  `resourceOrigins` 白名单有正负两向证据（`html-symbol.test.mjs` 44/44，浏览器侧
  `PROFILE_NEGATIVE_MODE=omit-resource-origins` 时准确变红）。
- **残留（都不在本主题内）**：
  1. 作者 HTML 的像素捕获仍未做 —— 本文结论是**不该做**，属设计结论而非欠账；
  2. 操作系统级输入法与原生弹层的像素归属归 [html-in-canvas-hittest](../../features/html-in-canvas-hittest/README.md)；
  3. 桌面打包 CSP 与版本矩阵归 [html-in-canvas-platform](../../features/html-in-canvas-platform/README.md)。
- **回看入口**：实现仍在 `packages/common/components/canvas-kernel/frontend/core/HtmlLiveLayer.vue`
  与同包的 `html-symbol.mjs`；重跑证据用
  `node --test packages/common/components/canvas-kernel/tests/html-symbol.test.mjs`。
