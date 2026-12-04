# 图元作者功能包（@zjarlin/scada-symbols）

「图元是谁写出来的」这一层：源码包编译（HTML / SVG / Vue SFC / 图表 / 模板五类图元）、Monaco 编辑器、
图元库（全局 + 工程两级）、回收站与资产变更历史，以及「共享图库」这一张页面。
编辑画布、运行画面、发布页都只是**消费**图元，图元的生产过程只在这里。

单独成包的理由是依赖方向与体积：编译图元要 `typescript`、`@babel/standalone`、`vue/compiler-sfc`、
`monaco-editor` 与 `node:vm`，这些只对「写图元的人」有意义。把编辑器与画布绑在一起，
运行态宿主（发布页、大屏、桌面端预览）就得替一个自己永远不打开的编辑器付打包代价；
反过来 `scada-editor` 只依赖本包的**产物与图元定义**，不依赖它的编辑器 UI。

## 目录

| 目录 | 职责 |
| --- | --- |
| `frontend/graphics/symbol-editor/` | 单图元编辑工作台：静态部件、源码（模板 / HTML / SVG / Vue、含多文件源码包）、图表、组件四个页签 + Monaco、草稿模型、Vue 预编译 |
| `frontend/graphics/symbol-editor/monaco-setup.ts` | Monaco 的 TS/HTML/CSS Worker 装配，只在本包内使用，不污染宿主全局 |
| `frontend/graphics/symbol-editor/symbol-draft.mjs` | 编辑中的图元草稿模型：字段归一化、从/向资产内容转换、脏标记 |
| `frontend/graphics/symbol-editor/symbol-code.mjs` | 项目图元标识派生：`custom_` 前缀 + 名称拼音（主体上限 73 位 = 后端 `SYMBOL_CODE` 的 80 位减前缀），重名加序号；与 `scada-editor` 的复合图元同一规则 |
| `frontend/graphics/symbol-editor/svg-symbol-model.mjs` | 把 SVG 文本规范成图元 `parts`（路径、取色 token、viewBox 换算） |
| `frontend/graphics/symbol-editor/symbol-html-model.mjs` | HTML 图元的规范化与保存判据入口（静态快照清洗在 `canvas-kernel/template`；`htmlSymbolSavable` 决定「有脚本」时不再用快照否决保存） |
| `frontend/graphics/symbol-editor/symbol-template-model.mjs` | 模板图元的源码/参数模型与表达式变量抽取 |
| `frontend/graphics/symbol-editor/vue-symbol-compiler.mjs` | Vue SFC 图元的编译（`vue/compiler-sfc` + Babel 剥 TS/JSX），产物是一份自包含文档：内联 Vue 运行时 + importmap + 真实 ES Module |
| `frontend/graphics/symbol-editor/symbol-source.mjs` | 源码自动识别：一段源码是 HTML、SVG 还是 Vue，据此选页签与校验器 |
| `frontend/graphics/symbol-editor/editor-wrap.mjs` | 编辑器周边的纯函数（分段、插入、缩进、选区换算），有本机可跑的用例 |
| `frontend/graphics/symbol-editor/editor-busy.css` | 编辑器周边的加载指示：一个圆环 + 转速，`MonacoTemplateEditor` 的加载态与「正在编译并预览…」共用，避免同一个对话框出现两种转速 |
| `frontend/graphics/symbol-editor/image-source.mjs` | 位图图元：尺寸探测与 data URL 生成 |
| `frontend/graphics/symbol-library/` | 图元库：全局库/工程库两个列表、编辑弹窗、回收站、`use-symbol-library` 取数与写回；`SymbolLibraryList.vue` / `SymbolLibraryCard.vue` 是列表与卡片的两个半边 |
| `frontend/graphics/symbol-library/global-symbols.ts` | 全局图元的装配清单（内置工业图元 + 插件图元），以及**两个回写方向相反**的合并函数（见下文「分类与分层」） |
| `frontend/graphics/symbol-source-package/` | 源码包编译：`index.mjs` 入口、`compiler.mjs`、`compact.mjs`、`limits.mjs`、npm 依赖解析与完整性校验、props 契约、组件运行时 |
| `frontend/graphics/symbol-source-package/examples/` | 两份现成源码包样例（`home-overview` 首页、`profile` 个人中心），同时是编译器的回归夹具 |
| `frontend/graphics/asset-history/` | 图元资产变更历史、引用查询与跳转（`AssetChanges.vue` / `AssetReferences.vue`） |
| `frontend/graphics/symbol-editor/symbol-sfc-recipe.mjs` | 图元配方 → 最小可用 Vue SFC：把五种内部写法机械翻译成普通工程能直接 `import` 的源码包 |
| `frontend/graphics/symbol-catalog/` | 「组件库」的数据层与页面：内置 + 租户图元的条目表、筛选、预览与源码导出（`use-symbol-catalog.ts` / `SymbolCatalog.vue`） |
| `frontend/graphics/SymbolParts.vue` `SymbolPreview.vue` `HtmlSymbolStage.vue` | 图元预览三件套：部件渲染、缩略图、实时 iframe 舞台（有脚本 / Vue 图元走它，无脚本的纯排版才用 `sandbox=""`） |
| `frontend/views/scada/symbols/index.vue` `frontend/views/scada/catalog/index.vue` | 「共享图库」与「组件库」两张页面 |

## 图元标识由名称派生（落库只读）

图元 `code` 不是作者填的，而是**名称的中文转拼音**：

- 新建 / 导入（导入时文件名就是名称）时，`symbol-editor/symbol-code.mjs` 的
  `symbolCodeFromName(name, taken)` 给出 `custom_` + 拼音（`三相电表` → `custom_sanXiangDianBiao`，
  撞名按 `uniqueIdentifier` 加序号 → `custom_bengZu2`），对话框里标识框 `readonly`。
- 空名称 / 纯符号（`——`）派不出主体，此时标识只剩 `custom_`，保存被拦下并提示
  「请填写名称：图元标识由名称自动转拼音生成」—— 不编 `custom_untitled` 这类回退名。
- 已有图元改名**不改标识**：它被画面节点 `node.symbol`、复合图元依赖快照与 `base_node_relation`
  按值引用，服务端也会以「资产标识与类型不可修改」拒掉。
- 规则与 `scada-editor` 的复合图元（`compositionCodeFromName`）同形同前缀，两包各留一份实现是
  因为互不依赖；派生算法本身仍只有 `@zjarlin/ui-foundation/value/name-identifier` 一处。

## 分类与两级分层

图元的 `category`（分类）与 `equipmentType`（设备族）是**图元定义的一部分**（`validateSymbolDefinition`
已经在校验这两个字段），所以「怎么把这些键读成中文、按什么顺序排」也必须只有一份。

真源在 **`scada-kernel` 的 `frontend/graphics/symbol-taxonomy.mjs`**：分类词典、设备族词典、
「分类/设备族」组合名、展示顺序与 `groupSymbols()`。三个包共用它 —— 画布调色板（`scada-editor`）、
图元工坊（本包）、工作台左列（`scada-ui`）。早先中文映射只存在于 `scada-editor` 的 local 词条里，
于是工坊里 579 张卡片的副标题一直是原始键（`treatment / valves / machines / vessels`）。

分两层，但**只在真的能分时才分**：

- 一级永远是分类：`处理设备 118`、`泵与传动 88`、`容器 80`、`阀门 92`…；
- 二级是设备族，仅当该分类下出现 ≥2 个非空设备族。阀门 92 条全是 `valve`，多插一层
  「阀门 › 阀门」只是噪音，所以平铺；子族按条数从多到少排。
- 没有声明设备族的条目不会被漏掉：分类分了子族时它们落在最后的「其他」格里。

同一个 `equipmentType` 在不同分类下含义不同（`tank` 在 `vessels` 是储罐、在 `treatment` 是罐与成套装置），
所以组合名逐条给：`EQUIPMENT_GROUP_LABELS`。

![图元工坊按分类与设备族分层](docs/workshop-symbol-families.png)

左侧分栏（`scada-ui` 的 `WorkspaceExplorer`）用的是同一份分组：分类节点 id 仍用原始键
（`category:treatment`），只把 `label` 换成中文；能分的分类下再插一层设备族节点。

图元编辑里的「分类」从图库已有的分类和设备族中级联选择，工作台内随目录重命名更新显示。选一级只保存分类；选二级同时保存设备族。新建仍默认选中「项目图库」。

## 搜索与分页

579 个图元铺成一屏网格时找一类只能靠滚动，所以整页工坊多了一条检索与分页：

- 搜索框按**词**匹配名称、标识、分类与设备族（中文名与原始键都算）。
  `处理设备 过滤` 这种「分类 + 设备族」的两段式查询能命中：每个词只要落在某处即可，
  不要求命中同一个字段。命中数写进统计行，与「共 N 个」并列。
- 分页在**筛选之后**切，边界落在最终渲染顺序（分类 → 设备族 → 条目）上。先切原始输入再按
  设备族渲染会让「第 2 页」显示第 1 页的卡片；按小节各自分页又会让每页条数随分类浮动。
  两者都不做：`symbol-page.mjs` 的 `pageSections()` 拍平、切片、再放回小节结构。
- 小节头与设备族头只在**本页真的有卡片**时出现，页尾不会留一个只剩标题的空小节；
  小节的计数仍是筛选后的该分类总数（「池体 30」而本页只放 4 张，读者知道自己停在哪一层）。
- 每页档位 12 / 24 / 48（与接口库同一组），默认 24；换关键词或换档位一律回到第 1 页。
- 左侧分栏点选一条图元时先翻到它所在的那一页再高亮（`reveal()`）；它被当前关键词挡住时
  **不**清空搜索词、也不空翻页 —— 翻过去也看不见，等于把用户刚打的字偷偷删掉。
- 整页工坊是「页头 + 统计 + 网格 + 分页条」的固定布局，只有网格自己滚：分页条被 24 张卡片
  推到两屏之外时，翻页要先滚到底再滚回顶部，等于没有分页。
- 两种空白说两句话：库本身没有图元时是「尚未导入全局图元」，有图元但这一词没命中才是
  「没有匹配的图元」。空态文案读的是**库的条数**（`symbols.length`），不是筛选后的结果 ——
  否则一次全量归档会被说成「搜不到」，看起来像丢数据。

纯函数与用例：`frontend/graphics/symbol-library/symbol-page.mjs` + `tests/symbol-page.test.mjs`
（拍平顺序、跨分类切片、空小节、页码收敛、多词检索）；浏览器验收 `ui/scripts/verify-symbol-paging.mjs`
（17 条，含「分栏选中跨页条目」「搜索挡住选中项」「归档到末页不存在时页码自己收敛」三个真实交互，
三种视口下分页条不被卡片顶出屏幕的布局断言，以及「库被删空 / 搜不到」两种空态的文案必须分开）。

### 两个回写入口的合并方向相反

工作台的租户资产缓存（`scada-host` 的 `scada-asset-cache.ts`）同时服务左侧分栏与本包的工坊，
两条链路写它的方式不同，混用一次就静默丢图元：

| 入口 | 交上来的形状 | 正确做法 |
| --- | --- | --- |
| 全局图元库 `GlobalSymbolLibrary` | 已经是「租户资产 + 刚取到的图元」合并好的整份 | 直接替换缓存 |
| 接口库 `ApiLibraryPanel` | 整租户状态（`/resource` 等端点的响应末尾也拼了全局图元） | `apiLibraryAssets()`：载荷带图元就以载荷为准，不带才拼回缓存里的图元 |

早先两个入口共用一句 `mergeGlobalSymbols(next, 缓存里的图元)` —— 它先把 `next` 里的 `SYMBOL`
过滤掉再拼缓存，而首次加载时缓存里还没有图元，于是 579 个图元被换成 0 个：
右侧卡片正常（走自己那份数据），左侧分栏永远显示「（空）」。

回归用例：`tests/global-symbols.test.mjs`（公式本身）+ `ui/scripts/verify-workshop-symbols.mjs`
（真实的 `WorkshopPanel` + 真实的 `WorkspaceExplorer` 共用一份缓存，从「（空）」到分类树的整条链路）。

## 页面

| 页面 | 组件路径 | `v-meta` |
| --- | --- | --- |
| 共享图库 | `frontend/views/scada/symbols/index.vue`（`defineOptions({ name: 'ScadaGlobalSymbols' })`） | `parentName: '组态'`、`name: '共享图库'` |
| 组件库 | `frontend/views/scada/catalog/index.vue`（`defineOptions({ name: 'ScadaSymbolCatalog' })`） | `parentName: '组态'`、`name: '组件库'` |

卡片交互：`SymbolLibraryCard.vue` 的 `page` 变体（工坊网格）整张卡片可点 ——
点预览图、点名称、点分类副标题都等于「编辑」，打开的就是右下角「编辑」按钮打开的那个
`SymbolEditorDialog`。动作区自带 `@click.stop`，点「归档」只弹确认框。
`inline` 变体（画布侧栏 22px 一行）不整卡可点：那里点名称是想选中，不是想改图元。
浏览器用例 `ui/scripts/verify-symbol-library.mjs` 的「点卡片本体即打开编辑器，点「归档」不会误开编辑器」
守住这两条（8 条全部通过）。

左侧分栏里的图元（`WorkspaceExplorer`）单击也会打开同一个编辑器：宿主发
`open-symbol: { code, seq }`，`ProjectSymbolLibrary` 按序号去重、等图元清单到达后再开，
处理完回 `opened` 让宿主清空请求。同一条再点一次会带新的 `seq`，所以关掉编辑器后还能再打开；
双击不会并排开两个对话框。
浏览器用例在 `ui/scripts/verify-workshop-symbols.mjs`（真实 `WorkshopPanel` + `WorkspaceExplorer`，
8 条里含「关掉再点同一条」「换一条则对话框换成新图元」「清单重新加载期间点条目请求不丢」）。

两张页面的分工：**共享图库**是图元工坊的入口（新建 / 导入 / 编辑 / 归档 / 回收站），
**组件库**是同一份图元的只读说明书（选中一个就能复制走它的最小可用 SFC）。
源码由同一个 `symbolRecipePackage` 生成，两个入口拿到的产物逐字相同。

页面锚点除 `parentName` + `name` 外还写了 `permission: 'scada:symbol:access'`；
`keepAlive: false` 是页面形状，写在同文件的 `defineOptions` 里（`v-meta` 只是兼容别名，门禁会报）。「组态」目录的 URL 取文件夹名（本页在 `frontend/views/scada/symbols/` 下 → 目录 `/scada`、页面 `/scada/symbols`），
所以只写 `parentName`，页面段与目录段都由文件位置推导。

## 依赖

| 依赖 | 形式 | 说明 |
| --- | --- | --- |
| `@zjarlin/scada-kernel` | `peerDependencies` | 图元目录、场景校验、脚本解释器（本包引用最多的一层） |
| `@zjarlin/scada-host` | `peerDependencies` | 图元与资产的读写端点、登录身份、中文词条 |
| `@zjarlin/scada-widgets` | `peerDependencies` | 组件图元注册表与内置图元，供图库列表展示 |
| `@zjarlin/canvas-kernel` | `peerDependencies` | 模板/HTML/SVG 的共享编译与清洗实现 |
| `@zjarlin/ui-kit` | `peerDependencies` | 图库列表与弹窗的布局组件 |
| `@zjarlin/ui-foundation` | `peerDependencies` | 标识派生：`value/identifier`（`uniqueIdentifier`）与 `value/name-identifier`（`identifierFromName`，拼音转写，全仓唯一实现）；`symbol-editor/symbol-code.mjs` 用它把图元名称转成 `custom_*` 标识 |
| `typescript` `@babel/standalone` `@vue/babel-plugin-jsx` | `peerDependencies`，版本由宿主钉住 | 源码包与 Vue SFC 编译 |
| `monaco-editor` | `peerDependencies` | 源码页签的编辑器 |
| `vue` `vue-i18n` `vue-router` `element-plus` `@element-plus/icons-vue` | `peerDependencies` | 界面、词条、路由与控件 |
| `assert` `vite` | `peerDependencies` | Babel JSX 助手在 Vite 下解析 `assert`；`@vue/babel-plugin-jsx` 的编译插件也挂在这里（`sourcePackageJsxCompiler`） |

方向：**只能依赖 `scada-kernel` / `scada-host` / `scada-widgets` 与公共包**。本包不依赖 `scada-editor`
与 `scada-runtime`：编辑器通过图元定义与本包的编译产物消费图元，运行态只消费「已保存的图元资产」。
源码包编译器不写数据库、不发请求，编译结果由调用方交给 `scada-host` 的资产接口保存。

## 边界

- 不做画布：本包没有选择、拖拽、撤销、属性面板；那些在 `scada-editor`。
- 不做运行态：图元的取值注入、运行事件、数据绑定在 `scada-runtime`；本包只产出图元定义与预览。
- 不做请求：所有图元库读写都经 `@scada-host/api/scadaApi.ts`，本包不出现 URL 常量。
- 不做图元内容校验的唯一事实源：模板/HTML 的快照清洗与保存判据在 `common/canvas-kernel`；
  本包只调用，不复制一份规则。
- **不设安全边界**：图元源码就是平台作者写的前端代码，与 Vue 官方的 SFC playground 同一定位。
  实时文档不设 `sandbox`、CSP 全放开、正文不清洗；Vue 图元允许 TypeScript / TSX / JSX、
  任意 npm 包（importmap → CDN）、动态 `import()`。能跑什么由作者负责，边界在「谁能编辑图元」。
- 仍然报错的都是**编译模型做不到**（不是安全策略）：顶层 `await`、`import.meta`、CSS 预处理器
  （`<style lang="scss">`）、块级 `src`、单文件里引用第二个文件（改用多文件源码包）、
  产物超过 3 MiB（图元库存不下）。
- 源码包的 npm 依赖仍有锁与完整性校验：那不是安全边界，而是「保存的产物与当时下载的字节一致」
  —— 否则一次重建就会让已保存的图元悄悄变成另一份代码。
- 不保存草稿到 localStorage：编辑中的草稿属于当前会话，落库只走资产接口。

## 验收

```bash
cd /path/to/<repo>
# 纯模型用例，本机可跑
node --test studio/packages/biz/scada-symbols/tests/editor-wrap.test.mjs \
           studio/packages/biz/scada-symbols/tests/symbol-draft.test.mjs
```

本机最近一次实测：两个文件合计 `# tests 6 / pass 6 / fail 0`。

其余用例走宿主别名钩子同样能在本地跑（`node --test` 直跑会报 `Cannot find package '@canvas-kernel/template'`，
那是别名未注册，不是用例失败）：

```bash
cd ui
node scripts/scada/run-tests.mjs '../studio/packages/biz/scada-symbols/tests/**/*.test.mjs'
```

2026-11-23 本地实测 `scada-symbols` 全部用例 511 条全绿（`node scripts/scada/run-tests.mjs '../studio/packages/biz/scada-*/tests/**/*.test.mjs'`
覆盖整个组态家族）。其中：

- `symbol-editor/vue-symbol-compiler.test.mjs`（16 条）：产物用 Babel 重新解析，逐条钉住历史缺陷
  ——类型标注残留、`component` 死代码、`'vue/'` 前缀映射、产物被二次包装后 importmap 丢失；
- `symbol-editor/symbol-sfc-recipe.corpus.test.mjs`（7 条）：真实内置图元 × 3 条编译链，含
  「运行时接受 TypeScript / TSX」一条；
- `symbol-source-package/{npm,props-contract,source-package}.test.mjs`（19 / 7 / 16 条）。

宿主 `package.json` 里 `test:code-in-database:model` 与 `test:symbol-npm:model` 引用的就是同一批用例。

类型检查与生产打包走 `cd ui && bun run typecheck`、`bun run build`；打包需要完整依赖树，在 182 TeamCity 执行。
