# HTML-in-Canvas：Vue 组件与脚本边界

负责人：画布 + 前端。范围：构建期组件与作者 HTML 的运行方式。

[首个交付切片](../../finished/html-in-canvas-component-layer/README.md) 使用构建期注册的真实 Vue 组件；SFC/TSX 由宿主构建，浏览器运行已编译组件。按钮、v-model、响应式状态与请求上抛均已验证。浏览器负责把 DOM 光栅化，无需为这类组件再写模板解释器，也不需要新增 `unsafe-eval`。

| 内容 | 当前承载方式 |
| --- | --- |
| 宿主构建期注册的可信 Vue 组件 | ComponentLayer：原生 drawable 或普通 DOM 回退，与宿主同权限 |
| 数据库保存的作者 HTML/内联脚本 | 现有清洗、iframe sandbox 与静态快照路径 |
| 图元表达式、VB 取值及业务脚本 | 现有解释器与宿主注入的脚本引擎，独立于像素渲染 |

画进 canvas 不是隔离；“用户自己写”不能自动成为可信组件。当前不将作者源码插入主文档执行，不迁移 iframe，也不删除现有脚本引擎。

历史研究 `/tmp/hic/ch157/{vue,cspd2}` 验证过 Vue 浏览器运行时编译；那种 template 字符串编译依赖 `unsafe-eval`，不代表本次预编译组件需要它。`innerHTML` / `insertAdjacentHTML` 插入的 script 不执行；脚本还受插入方式及 CSP 约束，不能仅按是否位于 Shadow DOM 判断。

当前验收：消费仓库 `ui/` 的 `npm run test:html-in-canvas:types` 和 `CHROME_EXECUTABLE=/path/to/chrome xvfb-run -a npm run test:html-in-canvas:browser`。多文件 Vue/TS/JS/CSS 的 Monaco 编辑、宿主侧静态编译和 iframe 预览已由 [源码包第一阶段](../code-in-database/README.md) 验收；作者源码仍只在 sandbox iframe 中执行。类型编译使用 transpileModule，不承诺完整 TypeScript 语义检查。原生 canvas 捕获作者代码与固定版本引用仍待实现。
