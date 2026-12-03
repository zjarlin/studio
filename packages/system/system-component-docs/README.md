# 组件库文档页（@zjarlin/system-component-docs-ui）

把 `studio/packages/common/components` 下各能力包**自带的** `README.md` 与 `docs/*.png`
在站内渲染成一个可分享的文档浏览界面：菜单入口是「扩展 → 组件库文档」
（`/extensions/component-docs`）。

本包**只有页面**：没有后端半边、不发 HTTP、不复制任何文档内容。文档的真源仍然是各组件包
自己目录里的那份 README —— 这里只是读者，读者不该成为第二处副本。

## 页面长什么样

| 区域 | 组件 | 说明 |
| --- | --- | --- |
| 顶栏 | `ContentWrap` + `ElInput` / `ElTag` / `ElButton` | 关键词过滤、包/文档计数、「总览」回退 |
| 左分栏 | `Finder`（`v-model:path`） | 包 → 文档两级；选中路径就是 URL 状态 |
| 右栏（已选） | `DocBlocks` / `DocInline` | 标题树 + 块级渲染（标题 / 段落 / 列表 / 表格 / 代码 / 引用 / 图片） |
| 右栏（未选） | `CardMatrix` + `ContentCard` | 包卡片矩阵总览，动作区是每篇文档的直达按钮 |

布局全部是通用组件的组合 + UnoCSS 工具类：页面里没有业务样式表，也没有 `scoped` 样式块。
列表一律由元数据 `v-for` 渲染（`DOC_MODEL` / `packageGroups()` / `finderItems()`），
选中状态一律走 `v-model` + URL，模板里不出现「第几篇文档」这类写死的分支。

**页面根节点用的是 `page-viewport`（`ui-kit/frontend/styles/page.css`），不是 `flex-1`。**
壳的 `.app-main` / `.app-content` 只有 `min-height`（长表单要能把壳顶出视口），
于是页面根的 `flex-1` 拿不到确定高度，`ElSplitter` 会被内容撑到 1203px（视口 1000），
Finder 两栏只剩顶部一小段、下方全空。`page-viewport` 按壳令牌算定高，并在页签条被关掉时
用 `:has()` 把 35px 还回来；凡是「整页内部独立滚动」的页面（分栏浏览、工作台、画布）都该用它。

## 文件分工

| 文件 | 职责 |
| --- | --- |
| `frontend/views/system/component-docs/doc-model.mjs` | 纯数据与纯函数：登记表 `DOC_MODEL`、分组、侧栏节点、链接分类、截图寻址、路径归一 |
| `…/markdown.mjs` | 零依赖 Markdown → **块结构**解析器（不产出 HTML 字符串，因此没有 `v-html`） |
| `…/doc-sources.ts` | 构建期 `import.meta.glob`：README 原文（`?raw`）与截图（`?url`），键名统一成「相对 `common/components`」 |
| `…/DocBlocks.vue` / `DocInline.vue` | 渲染件：块级分派与行内片段，递归处理引用块与嵌套强调 |
| `…/index.vue` | 页面：装配、URL 同步、锚点滚动 |
| `tests/doc-model.test.mjs` | 登记表与磁盘一致、链接可达、截图归属、链接分类 |
| `tests/markdown.test.mjs` | 解析器语法回归（含「未闭合语法原样保留」这类负例） |

`pages.ts` 只认 `frontend/views/**/index.vue`：同目录的 `DocBlocks.vue` / `DocInline.vue`
是渲染件不是菜单页（没有 `v-meta`，收进来只会多两条无名页面）。

## 新增一篇文档要改什么

1. 在组件包自己的目录写 `README.md`（文案与截图跟着实现走，这是仓库既有约束，不在本页重复）；
2. 在 `doc-model.mjs` 的 `DOC_MODEL` 里加一条登记项（顺序即侧栏顺序）；
3. 跑一遍：

```bash
node --test 'studio/packages/system/system-component-docs/tests/**/*.test.mjs'
```

它会把「登记了但文件不存在」「存在但没登记」「README 里的相对链接打不开」
「截图跑出了自己的 `docs/`」四种情况一次报全。登记表写错不会在页面上抛错 ——
只会显示「文档缺失」或造一条死链，所以这条用例比渲染更重要。

## 为什么不引 `markdown-it`

本仓只有 `system-agent` 的驱动把 `markdown-it` 当 peer，且没有类型声明；给一个只读文档页
新增依赖会动 `bun.lock`，而 TeamCity 用 `--frozen-lockfile` 安装。这里的输入面很窄
（组件 README），输出是结构化块而不是 HTML，渲染侧按 `block` / `span` 逐个 `v-for`，
天然不需要 `v-html`，也就不存在注入面。语法不支持的部分（HTML 块、嵌套列表、脚注）
会被当成普通段落 —— 宁可显示得朴素，也不做「看起来支持、实际渲染错」的半个解析器。

## 为什么 `.mjs` 旁边有 `.d.mts`

纯逻辑放 `.mjs`（`node --test` 可直接跑，不经构建），但宿主 `ui/tsconfig.json` 不开 `checkJs`，
`.mjs` 在 `vue-tsc` 那边会被推断成 `any` —— 直接用会得到「`CardMatrix` 的 `item` 是
`unknown`」这一串 TS18046。所以同目录各配一份 `.d.mts` 描述导出形状（与
`ui-kit/features/navigation/*.d.mts` 同一惯例），实现仍然只有 `.mjs` 一份。

## 页面形状

`defineOptions({ name: 'SystemComponentDocs', keepAlive: false })`；
`v-meta` 只写 `parent` / `parentName` / `name` / `desc`。
`keepAlive: false` 的理由：选中文档与滚动位置都在 URL 上，缓存实例没有收益，
反而会让「换租户 / 换角色后权限变了」的侧栏读到上一份菜单快照。
