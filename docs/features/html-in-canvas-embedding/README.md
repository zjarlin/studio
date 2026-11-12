# HTML-in-Canvas：iframe / srcdoc / 跨源的安全边界

**负责人**：安全
**范围**：`HtmlLiveLayer.vue` 的承载方式决策、不可信内容策略。
当前 [ComponentLayer 切片](../../finished/html-in-canvas-component-layer/README.md) 只接入构建期注册的可信 Vue 组件，作者 HTML 的现有 iframe 路径保留。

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
