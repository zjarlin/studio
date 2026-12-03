# common/components —— 通用组件与画布能力包

本目录是**与业务无关**的前端能力包集合：组件、画布内核、端口与纯函数。
它不认识任何业务域（IoT / 组态 / 系统管理），业务侧的复用一律走 `biz` / `system` 包里的薄包装。

宿主与业务包按两种方式消费：

- 裸包名：`@zjarlin/finder`、`@zjarlin/icon-rail`、`@zjarlin/ui-foundation`（`exports` 决定入口）；
- 前缀别名：`@zjarlin/components` 指向**本目录根**（`ui/vite.config.ts` 的 `@zjarlin/components`），
  新增子包不必再登记别名。`.vue` 不是目录入口，导入要写到文件
  （`@zjarlin/components/mobile-components/okm-nav-bar/index.vue`）。

## 包清单

| 包 | 目录 | 用途 |
| --- | --- | --- |
| [`@zjarlin/ui-foundation`](./ui-foundation/README.md) | `ui-foundation/` | 纯函数、类型与少量 Vue 辅助（断言、id、JSON、分页、颜色、CSS 变量、时间格式化…），不产出像素 |
| [`@zjarlin/icon-rail`](./icon-rail/README.md) | `icon-rail/` | 竖向图标导轨：一列等宽按钮只有一项选中，图标走插槽 |
| [`@zjarlin/finder`](./finder/README.md) | `finder/` | Finder 式分栏浏览：选中路径即数据，只认 `id` / `label` / `children` |
| `mobile-components` | `mobile-components/` | 移动端页面用的通用件，靠宿主的 Vant 全局注册；见 [`okm-nav-bar`](./mobile-components/okm-nav-bar/README.md) |
| [`@zjarlin/canvas-kernel`](./canvas-kernel/README.md) | `canvas-kernel/` | LeaferJS 画布内核：视口、插件注册表、图元模板 / HTML 图元编译器，零业务认知 |
| [`@zjarlin/large-screen-cockpit`](./large-screen-cockpit/README.md) | `large-screen-cockpit/` | 首屏驾驶舱**槽位**：选哪份画面、呈现器 SPI；画面本身由业务插件注册 |
| [`@zjarlin/online-openapi-ui`](./online-openapi/README.md) | `online-openapi/` | 接口资产（方法 + URL + 头 + 体）的编辑、OpenAPI / curl 导入与在线取值；不发 HTTP，端口由宿主注入 |

## 依赖方向

```
ui-foundation
   ├── icon-rail          （纯展示，只依赖 vue）
   ├── finder             （vue + element-plus）
   └── canvas-kernel      （纯逻辑 + 模板编译器）
            ├── large-screen-cockpit   （槽位 + 呈现器 SPI，画面在业务包）
            └── online-openapi         （接口资产编辑器，端口回宿主）

mobile-components 只依赖宿主全局注册的 Vant，不依赖上面任何一个包
```

`common` 不得反向依赖 `system` / `biz`，也不得 import 宿主 `ui/src`。
`large-screen-cockpit` 与 `online-openapi` 的「业务语义」全部经端口 / 贡献点注入，
装一个包不会顺带把某个业务域带进来。

## 文档与截图跟着实现走

每个组件目录自带 `README.md`；截图放组件自己的 `docs/*.png`，**不许**集中到
`docs/components/` 这类聚合目录（图片与实现的对应关系只能靠目录名记忆，必然漂移）。
结构由门禁守着：

```bash
node studio/scripts/component-docs/index.mjs
```

它检查：组件目录有源码就必须有 README；README 引用的图必须在自己的 `./docs/` 下且被引用；
表格里的 prop / 事件名必须在源码里存在；包级 README（本文件）必须链接到每个组件的 README。

门禁只覆盖 `ui-kit` / `icon-rail` / `finder` / `large-screen-cockpit` / `system-dict`
五处组件根；`mobile-components` 目前没有独立清单（移动件由业务页面直接按文件引用），
所以它的 README 靠评审保证。

## 站内文档页

本目录下所有 `README.md` 会被 `@zjarlin/system-component-docs-ui` 的页面
「扩展 → 组件库文档」（`/extensions/component-docs`）在站内渲染：

- 左栏是包 → 文档的分栏浏览，选中项进 URL（`?doc=<包>/<子文档>`），可直接分享；
- 右栏把 Markdown 解析成块结构渲染（标题 / 段落 / 列表 / 表格 / 代码 / 引用 / 图片），
  源码里的 `` `反引号` `` 与相对链接照常工作，站内 `.md` 链接会切成另一篇文档；
- 未选中文档时是卡片矩阵总览，可按标题、包名与正文关键词过滤。

页面只读**元数据**（`system-component-docs/frontend/views/system/component-docs/doc-model.mjs`
的 `DOC_MODEL`）来决定有哪些包、哪些文档、侧栏顺序；文案与截图仍然只住在各自的目录里。
README 原文与 `docs/*.png` 由同目录的 `doc-sources.ts` 在**构建期**用 `import.meta.glob` 内联，
不经后端、不新增运行时依赖。

因此**新增能力包时补一份 `README.md` 就够，但要同时加一条元数据**：在 `DOC_MODEL` 里追加
`{ doc, package, packageLabel, packageSummary, title, summary }`。漏登记不会报错，只会让
这篇文档在站内点不到 —— `system-component-docs/tests/doc-model.test.mjs` 的
「每个能力包的 README 都登记了」就是守这一条（也顺手校验链接、截图与锚点可达）。
