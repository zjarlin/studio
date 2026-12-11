# ui-kit 按功能拆包（最小可用功能包）

> 实施状态（2026-12-11）：已完成。`ui-ports`、`ui-theme`、`ui-icon`、`ui-overlay`、`ui-data-view`、`ui-form-kit`、`ui-uploader`、`ui-editor`、`ui-map-picker`、`ui-compose` 已落地；导航展示控件归 `@zjarlin/navigation`，`ui-kit` 只保留 Element Plus/端口装配与全局类型。当前验收见宿主规格 [ui-kit-feature-split](../../../docs/features/ui-kit-feature-split/README.md)。下文的旧批次、旧包名（如 `ui-transport`/`ui-demo-seed`）保留为历史分析，不代表当前目录结构。

负责人：@owner-frontend。规格：[ui-kit-package-split.feature](./ui-kit-package-split.feature)。
工具口径：`codegraph`（`codegraph-cli@0.1.0`，bin `codemap`）建索引 + 逐文件说明符扫描，两者结论一致。

## 范围

把 `studio/packages/common/ui-kit`（254 个文件 / 17997 行，不含 `tests/`；口径见下）按「一个功能一个包」
收拢进 `studio/packages/common/**` 的四个桶，让「装哪个包」变成独立决定：

- 只装 `@zjarlin/ui-form-kit` 就得到一套声明式表单（Form / FormDialog / Search / InputPassword / TreeCascader）；
- 只装 `@zjarlin/ui-ports` + `@zjarlin/ui-transport` 就得到可复用的宿主端口与请求策略层，不带任何组件像素；
- 只装 `@zjarlin/ui-compose` 就得到权限门、内容外壳、注册表解析器与整页兜底。

拆完之后 `@zjarlin/ui-kit` 只剩**装配壳**：`./di` 的 `CompiletimePlugin` 编排、样式聚合入口与包级索引文档，
它 peer 依赖其余 UI 包（与 `@zjarlin/scada-ui` 对 11 个组态包的装配关系同构）。

不做：

- 不改任何组件的模板、props、事件与视觉，不改 `defineOptions({ name })`，不改后端菜单 `component` 与页面 URL。
- 不新增、不删除菜单页面；本次不动 `packages/{system,biz}` 的业务实现（只改它们的 import 说明符与清单）。
- 不发布 npm 制品，不做跨宿主的运行期插件市场；包仍是不产物化的源码包（Vite 直吃源码）。
- 不在本主题内改 `@zjarlin/layout` 的壳结构，只把 `styles/shell.css` 归还给它（见第 3 批）。

## 结论：一个包名里装着六类互不相干的东西

数据来自 `codegraph` 索引（143 文件 / 1060 符号 / 1735 边）与逐文件说明符统计（**256 个消费文件、
126 个不同说明符**；复现：`grep -rln --include='*.ts' --include='*.tsx' --include='*.vue'
--include='*.mjs' --include='*.mts' -E '@ui-kit/|@zjarlin/ui-kit/' studio ui | grep -v node_modules
| grep -v 'studio/packages/common/ui-kit/' | wc -l`）。引用次数是**代码文件**计数，不含文档；
其中 5 个是测试夹具文件。

规模口径（可复现）：`git archive HEAD -- packages/common/ui-kit` 取出基线，统计 `tests/` 之外的
`.ts/.tsx/.vue/.mjs/.mts/.css`（计入行数）与 `.png/.svg/.gif`（只计文件，行数记 0）：

```bash
cd studio && rm -rf /tmp/uikit-head && mkdir -p /tmp/uikit-head \
  && git archive HEAD packages/common/ui-kit | tar -x -C /tmp/uikit-head
cd /tmp/uikit-head/packages/common/ui-kit
find . -type f -not -path './tests/*' \
  \( -name '*.ts' -o -name '*.vue' -o -name '*.tsx' -o -name '*.mjs' -o -name '*.mts' -o -name '*.css' \
     -o -name '*.png' -o -name '*.svg' -o -name '*.gif' \) | wc -l     # → 254
# 行数只对源码后缀求和 → 17997
```

六类东西是：**系统域 REST 契约**（`system-services`）、**宿主端口 + 内核插件**（`host`/`shared`/`di`）、
**登录会话编排与登录页**（`features/account`）、**演示种子**（`features/system-demo`）、
**壳样式**（`styles/shell.css`）、**业务命名的组件**（`dict-tag`）；剩下的大头（组件、`utils`、`types`、
`http`、`navigation`、`styles` 的 5 个 css）才是这个包本该承担的通用 UI。

下面每个分组的数字按**归属表逐文件分配**后统计，20 个分组零重复、零遗漏，合计 254 文件 / 17997 行。

| 现位置 | 文件/行数 | 外部引用 | 说明 |
| --- | --- | --- | --- |
| `frontend/system-services/**`（27 个 `.ts`） | 27f / 2097 loc | 133 条 / 69 文件 / 12 包 | 全是 `system/*`、`infra/api-*-log` 的 REST 契约。系统域知识住在 `common` 是既有边界缺陷 |
| `frontend/host/**` + `shared/**` + `frontend/di.ts` + `shared/api.ts` + 4 个端口工具 + `useCache` | 34f / 1876 loc | 179 条 / 153 文件 / 32 包 | 宿主端口 + 内核插件。（`host` 单独 121 条 / 117 文件 / 23 包，`shared/*` 55 条 / 39 文件 / 21 包） |
| `frontend/features/account/**` | 13f / 1237 loc | 4 条 / 4 文件 / 4 包 | 登录表单、验证码、刷新令牌、个人资料。业务语义，不属于通用 UI |
| `frontend/features/system-demo/**` | 4f / 906 loc | **0**（只被包内 `utils/dict.ts`、`config/axios` 引用） | 演示数据种子，被请求策略层与字典端口硬绑 |
| `frontend/components/dict-tag/**` | 2f / 70 loc | 7 条 / 7 文件 / 4 包 | `DictTag` 是规范里点名要退役的业务名 |
| `frontend/styles/shell.css` | 1f / 531 loc | 0（类名全在 `@zjarlin/layout`） | 壳样式放错了包 |
| `frontend/hooks/use{Icon,ScrollTo,NProgress,Now,Table,CrudSchemas}.ts` | 6f / 672 loc | 0 | 死代码（`useTable`/`useCrudSchemas` 仅被自己注释提到） |
| `frontend/utils/constants.ts` | 1f / 459 loc | 18 条 / 18 文件 / 9 包（只用到 5 个枚举） | 30 个导出里 25 个零引用（商城 / BPM / ERP / 用户类型 / 角色类型 / 定时任务） |

其余分组的消费规模（同一口径，供排批次用）：`utils/*` 95 条 / 78 文件 / 19 包（其中 `format-time` 43、
`constants` 18、`download` 13 最大）、`types` 20 条 / 20 文件 / 6 包、`features/navigation` 14 条 + `navigation-menu`
9 条（合计 5 + 3 个包）、`styles/theme.css` 5 条 / 2 包、`config/axios` 4 条 / 2 包、`http` 2 条 / 1 包、
`high-level` 23 条 / 17 文件 / 9 包、`./di` 3 条 / 1 包（`ui/src` 与宿主脚本）。

上表只列「装错包」与「该删」的部分；其余 13 个功能分组（组件、`utils` 剩下的纯函数、`types`、
`http`、`features/navigation`、`styles` 的其余 5 个 css）在下面的目标包里逐条给出。

## 目标包与归属

四个桶沿用既有的 `packages/common/{components,infra,infra-ui}/`，**不新开桶**：

| 新包 | 桶 | 文件/行数 | 内容 | 允许的包依赖 |
| --- | --- | --- | --- | --- |
| `@zjarlin/ui-foundation` | `common/components` | 23f / 2003 loc | `utils/{is,id,blob,json,css,color,design,logger,tsxHelper,propTypes,paging,insecure-asset,format-time,download,logoFile,constants}`（15 个）+ `types/{index,schema,crud,api,router-meta.d,vue-shims.d,global.d}`（7 个） | 实测外部 import 只有 `vue`（`tsxHelper` / `schema` / `vue-shims`）、`vue-types`（`propTypes`）、`dayjs` + `element-plus`（`format-time.ts:2` 只有 `import type { TableColumnCtx }`，是纯类型，`vue-tsc` 期即擦除） |
| `@zjarlin/ui-ports` | `common/infra-ui` | 34f / 1876 loc | `shared/*` 12 个端口契约、`host/*` 10 个端口模块、`frontend/di.ts` 的 7 个内核插件、`shared/api.ts`（验证码 HTTP 默认实现）、`config/application.ts`、`host-configuration.ts`、`host-icon-renderer.ts`、`types/{cordis-host,auto-imports}.d.ts`、`utils/{file-path,devtools,permission,dict}`、`hooks/useCache.ts` | `cordis-ext` / `config-center` / `i18n` / `devtools` / `captcha` / **`system-auth`（见「已知例外」）** |
| `@zjarlin/ui-transport` | `common/infra` | 8f / 620 loc | `http/*`（容器门面）、`config/axios/*`（演示路由 + 401 无感刷新 + 错误文案 + 菜单变更事件） | `ui-ports`、`system-auth`、`ui-navigation`、`ui-demo-seed` |
| `@zjarlin/ui-navigation` | `common/infra-ui` | 17f / 1241 loc | `features/navigation/*`（catalog / access / events / defaults / useMenuNavigation）+ `components/navigation-menu/*`（10 个文件） | `ui-foundation`、`ui-ports`、`ui-icon`、`tree-kit`、`vue-router` |
| `@zjarlin/ui-icon` | `common/components` | 6f / 152 loc | `components/{icon,icon-select}` | `ui-ports`（`HOST_ICON_RENDERER`）、`element-plus` |
| `@zjarlin/ui-overlay` | `common/components` | 20f / 768 loc | `components/{dialog,drawer,tooltip,context-menu,backtop,brand-icon,x-button}` | `ui-icon`、`element-plus` |
| `@zjarlin/ui-form-kit` | `common/infra-ui` | 25f / 1744 loc | `components/{form,form-create,form-dialog,search,input-password,tree-cascader}`、`hooks/useForm.ts` | `ui-foundation`、`ui-icon`、`ui-overlay`、`ui-uploader`、`ui-editor` |
| `@zjarlin/ui-data-view` | `common/infra-ui` | 25f / 1126 loc | `components/{table,pagination,descriptions,qrcode,image-viewer,error}` + `assets/svgs`（403/404/500） | `ui-foundation`、`ui-overlay`、`ui-ports`（`mobile`）、`element-plus`、`qrcode`、`dayjs` |
| `@zjarlin/ui-uploader` | `common/components` | 15f / 1565 loc | `components/{upload-file,cropper}` + `assets/imgs/avatar.gif` | `ui-foundation`、`ui-ports`（`UploadFileApi`）、`ui-data-view`（`ImageViewer`）、`ui-overlay`（`Dialog`/`XButton`）、`i18n` |
| `@zjarlin/ui-editor` | `common/components` | 4f / 253 loc | `components/editor` | `ui-foundation`、`ui-ports`、`ui-uploader`（`getUploadUrl`）、`@wangeditor/*` |
| `@zjarlin/ui-map-picker` | `common/components` | 1f / 382 loc | `components/map/Map.vue` | `@amap/amap-jsapi-loader`、`element-plus` |
| `@zjarlin/ui-compose` | `common/components` | 16f / 487 loc | `components/high-level/*`（Auth / CardMatrix / ContentCard / ContentWrap / DetailWorkspacePanel / RouteFallback）+ `page-components.ts` | `ui-foundation`、`ui-ports`、`ui-icon`、`ui-navigation`、`ui-overlay` |
| `@zjarlin/ui-theme` | `common/infra-ui` | 5f / 232 loc | `styles/{theme,tokens,base,element,page}.css`（`theme.css` 是 `@import` 聚合入口，随包走） | 无代码依赖 |
| `@zjarlin/ui-demo-seed` | `common/infra` | 4f / 906 loc | `features/system-demo/{model,seeds}.mjs` + 两个 `.d.mts`（演示请求路由与字典种子） | 无（纯函数 + `localStorage` 入参） |
| `@zjarlin/ui-kit`（瘦身后） | `common/ui-kit` | 根 `di.ts` 21 loc + 文档 | 根 `di.ts` 只做两边 provider 的再导出汇合（`./di` 是宿主依赖发现器唯一读取的入口；API 默认实现在 `shared/api.ts`，`frontend/di.ts` 是内核插件）；`./styles/theme.css` 转发到 `ui-theme` | 以上全部 UI 包（peer） |

对账（合计 = 基线 254f / 17997 loc，零重复零遗漏）：13 个新包 **199f / 12449 loc** +
`ui-demo-seed` **4f / 906 loc** + 迁出 `common` **43f / 3935 loc**（`system-services` 27f/2097 +
`features/account` 13f/1237 + `dict-tag` 2f/70 + `shell.css` 归还 `layout` 1f/531）+
`ui-kit` 壳（根 `di.ts`）**1f / 21 loc** + 批次 0 已删 **7f / 686 loc**。

**`system-demo` 的归属决策**：它被两处硬绑——`config/axios/index.ts` 的 `createDemoTransport`（`dataMode: 'demo'`
时的假后端）与 `utils/dict.ts` 的 `DICTIONARIES`（未接后端时的字典种子）。这两处分别属于 `ui-transport`
与 `ui-ports`，若把种子塞进任一方都会造成「端口包依赖假后端」或「传输包依赖字典」的反向边，
所以**单独成包 `ui-demo-seed`**（零依赖纯函数），由 `ui-transport` 与 `ui-ports` 各自 peer 依赖；
产品构建里若不需要演示模式，可以不装它并把 `dataMode` 固定为 `api`（届时两处调用改成注入的空实现）。

### 每个新包的真实裸依赖（实测，用于写 `peerDependencies`）

逐包扫 `from '…'` / `import('…')` 的裸说明符（排除 `@zjarlin/*`、`@studio/*`、相对路径、`virtual:*`）：

| 新包 | 裸依赖 | 可独立安装？ |
| --- | --- | --- |
| `ui-foundation` | `vue` `vue-router` `vue-types` `dayjs` `element-plus` | `element-plus` 与 `vue-router` 只出现在 `types/*` 的 `import type`，`vue-tsc` 期擦除；若省掉这两条 peer，需把这 3 个 `.d.ts` 一并裁出（不建议，`router-meta.d.ts` 是类型补全的唯一来源） |
| `ui-ports` | `vue` `vue-router` `element-plus` `@deepseek-ai/cordis` `@purge-icons/generated` | `element-plus` 仅来自 `frontend/di.ts` 的 `ElementPlusCompiletimePlugin`（内核插件），**组件包**不依赖它 |
| `ui-transport` | `axios` `qs` `element-plus` | `element-plus` 仅 `ElMessage` 错误文案 → 换成 `HOST_MESSAGE` 端口后即可零 UI 依赖 |
| `ui-navigation` | `vue` `vue-router` `element-plus` `@element-plus/icons-vue` | 是（依赖 `ui-ports` / `ui-foundation` / `ui-icon`） |
| `ui-icon` | `vue` `element-plus` `@element-plus/icons-vue` `@purge-icons/generated` | 是（`@purge-icons/generated` 是 Vite 虚拟模块，需宿主开插件） |
| `ui-overlay` | `vue` `element-plus` `@element-plus/icons-vue` | 是 |
| `ui-form-kit` | `vue` `element-plus` `lodash-es` `@zxcvbn-ts/core` | 是（`@zxcvbn-ts/core` 只有 `InputPassword` 的 `strength` 用，可改可选 peer） |
| `ui-data-view` | `vue` `element-plus` `dayjs` `lodash-es` `qrcode` | 是 |
| `ui-uploader` | `vue` `element-plus` `@element-plus/icons-vue` `@vueuse/core` `axios` `cropperjs` | `axios` 用于**直传 MinIO 预签名地址**（`useUpload.ts:44` 的 `axios.put`，因为 `ElUpload.ajaxUpload` 用 `FormData`、Minio 不认），是真实运行时依赖，必须保留 |
| `ui-editor` | `vue` `element-plus` `@wangeditor/editor` `@wangeditor/editor-for-vue` | 是 |
| `ui-map-picker` | `vue` `element-plus` `@amap/amap-jsapi-loader` | 是（脚本在运行时按需加载，`Map.vue` 不静态引 AMap JS） |
| `ui-compose` | `vue` `vue-router` `element-plus` | 是 |
| `ui-theme` | `element-plus`（`theme.css:19-20` 的 `@import 'element-plus/dist/index.css'` 与 `theme-chalk/dark/css-vars.css`，是 CSS 依赖不是 JS 依赖） | `tokens.css` / `base.css` / `element.css` 可零依赖单独使用；`theme.css` 作为聚合入口需要装 Element Plus |
| `ui-demo-seed` | 无 | 是（零依赖纯函数） |

「最小可用」的判据落到这里：`ui-foundation` / `ui-ports` / `ui-transport` / `ui-demo-seed` / `ui-theme`
这五个包**不含任何组件像素**，任何宿主装上就能用；组件包按功能单装，互相之间只沿上面的
下向边组合。

### 迁出 `common` 的部分（不属于通用 UI）

| 现内容 | 去哪个包 | 依据 |
| --- | --- | --- |
| `frontend/system-services/**` | `system/system-foundation`（或新增 `system/system-api` 契约包） | 契约逐条对应 `/system/*` 端点，11 个消费方全是 `system/*` + `biz/iot` |
| `frontend/features/account/**`（13f / 1237 loc） | `system/system-auth`（`LoginForm.vue` / `ServerCaptcha.vue` / `CaptchaChallenge.vue` / `account.ts` / `refresh.mjs` / `profileAccount.ts`）与 `system/system-user-profile`（`profileUpload.mjs` / `DictTag` 之外的个人资料上传） | 登录会话与个人资料是平台系统域；`biz/login-ui` 已只消费展示层 |
| `frontend/features/account/dict.mjs`（`parseDictDataList`） | `system/system-dict` 的 shared（导出成公有名字） | 它把后端精简字典**转成显示结构**，箭头指向系统字典用例；现在挂在 `ui-ports/utils/dict.ts` 上只是历史巧合 |
| `frontend/components/dict-tag/**` | `system/system-dict` 的薄包装 `TagList` / `EnumTag` | `packages/vue-component-convention.md` 明确 `DictTag` 是历史特化名，不得留在 `common` |
| `frontend/styles/shell.css` | `common/infra-ui/layout`（`frontend/styles/shell.css`） | 类名 `admin-layout` / `app-navigation` / `app-content` 全部只出现在 layout 的 SFC 里 |
| `frontend/utils/constants.ts` 里 25 个零引用枚举 | 直接删除 | 逐条 `grep` 复核：`PayChannelEnum` / `TradeOrderStatusEnum` / `BpmModelType` / `UserTypeEnum` / `SystemRoleTypeEnum` / `InfraJobStatusEnum` 等全仓 0 引用；保留 `CommonStatusEnum`（14 处）、`SystemMenuTypeEnum`、`SystemDataScopeEnum`、`SystemUserSocialTypeEnum`、`InfraApiErrorLogProcessStatusEnum` |

### 就地删除

| 内容 | 证据 |
| --- | --- |
| `hooks/useIcon.ts`、`useScrollTo.ts`、`useNProgress.ts`、`useNow.ts`、`useTable.ts`、`useCrudSchemas.ts`（6f / 678 loc） | 除自身定义外全仓 0 引用；`useForm` 只被包内 `Search.vue` 用（随 `ui-form-kit` 走） |
| `styles/page.css` 的四处死规则（`.page-header`(含 `h1`)、`.page-description`、`.table-toolbar`、移动端 `.page-header h1`） | 逐类 `grep` 确认 0 使用；剩 `.page-card`（`axios-configuration` 两个 SFC + `MediaView` 类名）、`.page-content-wrap > .el-card__body`（`ContentWrap`）、`.table-actions`（`scada-runtime` 的 `ProjectResources`）三处仍在用，随 `ui-compose` / `ui-data-view` 走，**不能整文件删** |
| `utils/formRules.ts` | 唯一 import 是 `../host/i18n`（该路径不存在，已是悬空引用），且全仓 0 引用 |
| 无（保留 `utils/json.ts`） | 复核结论：`form-create/src/useApiSelect.tsx` 的 `jsonParse(props.data)` 依赖**宽松语义**（解析失败返回原串），而 `@zjarlin/json-kit` 的 `parseJsonText` 是**严格抛错**；json-kit 源码注释明确写了这条差异。语义不同，不合并，随 `ui-form-kit` 一起搬 |
| `package.json` 的 `"@zjarlin/ui-kit": "workspace:*"` 自依赖 | 自引用 peer，删掉 |

## 依赖关系（拆包后必须无环）

实测方式：对基线的全部源码做逐条 `import`/`from` 静态扫描，按归属表把每条说明符解析到目标包
（相对路径按 `path.resolve`、`@ui-kit/x` 按 `frontend/x`），只保留跨包边。下面是**实测边集**
（数字＝该方向的说明符条数；按源包聚合），不是设计意图：

```
ui-foundation  → ui-ports(1*)
ui-ports       → ui-foundation(3) / ui-demo-seed(1) / sys:account(1*) / sys:system-foundation(1*)
ui-transport   → ui-ports(6) / ui-demo-seed(3) / ui-navigation(2) / sys:account(1*)
ui-icon        → ui-ports(1)
ui-overlay     → ui-icon(5) / ui-foundation(1)
ui-navigation  → ui-ports(2) / ui-foundation(1) / sys:account(1*)
ui-data-view   → ui-foundation(14) / ui-icon(1) / ui-ports(1) / ui-overlay(1)
ui-form-kit    → ui-foundation(21) / ui-icon(3) / ui-ports(2) / ui-editor(1) / ui-uploader(1) / ui-overlay(1) / ui-transport(1*)
ui-uploader    → ui-foundation(9) / ui-ports(3) / ui-overlay(2)
ui-editor      → ui-foundation(2) / ui-ports(1) / ui-uploader(1)
ui-compose     → ui-overlay(3) / ui-icon(2) / ui-ports(2) / ui-navigation(2) / ui-data-view(1) / sys:dict-tag(1*)
sys:account    → ui-ports(7) / ui-navigation(2)
sys:dict-tag   → ui-foundation(2)
sys:system-foundation → ui-ports(2)
```

（`ui-theme`、`ui-map-picker`、`ui-demo-seed` 没有出边；`ui-navigation → ui-foundation` 只有 1 条，
且该文件 `useMenuNavigation.ts` 同时依赖 `sys:account`，批次 2 下沉会话编排后会一起消失。）

`*` 标的三组是**必须处理的边界问题**，其余边都朝下、无环：

| 边 | 出现位置 | 处理 |
| --- | --- | --- |
| `ui-foundation → ui-ports`（悬空） | `frontend/utils/formRules.ts` 的 `../host/i18n`（该路径不存在） | 批次 0 **已删文件**，边消失 |
| `ui-ports → system-auth / system-dict` | `host/index.ts`、`host/config.ts` 的相对路径；`utils/dict.ts` 的 `features/account/dict.mjs` | 改成 `@zjarlin/system-auth/port`、`@zjarlin/config-center/shared`、`@zjarlin/system-dict/shared`（具名入口，方向不变，见「已知例外」） |
| `ui-ports → system-foundation` | `shared/system-services.ts` 用 `Token<SystemServices>` 引用 27 个契约目录 | `SYSTEM_SERVICES` 令牌必须与契约同包（否则端口包反向依赖系统域）。**决策：令牌随 `system-foundation` 走**，`ui-ports` 不再导出它；消费方只有 `ui/test/package-di.test.ts`（相对路径直引；原 `ui-alert/PreviewWrapper.vue` 已于 2026-12-02 随预览脚手架一起删除） |
| `ui-navigation → account`、`ui-transport → account` | `useMenuNavigation.ts` 的 `accountState/loadProfile`、`config/axios/index.ts` 的 `createSessionRefresher` | 两者都是**会话编排**（登录态、权限、刷新），不是 UI：随批次 2 一起下沉到 `ui-ports` 的会话端口，`system-auth` 只留「服务端会话存储」；`LoginForm.vue` 这类纯展示才迁 `system-auth` |
| `ui-compose → dict-tag` | `page-components.ts` 全局注册 `DictTag` | 注册表按名注册，值改为 `system-dict` 的 `TagList`；`page-components.ts` 是 `installPageComponents` 的装配点，允许它依赖 `system-*`（装配壳的固有职责），写进台账 |
| `ui-form-kit → ui-transport` | `form-create/src/useApiSelect.tsx` 直接 `import request from '../../../http'` | 这是**唯一**让表单包绑死请求单例的地方。改为可选注入（`useService(SYSTEM_SERVICES, { optional: true })` 或 props 传入 fetcher），把边降成可选 peer |
| `ui-form-kit → ui-editor / ui-uploader` | `Form` 的 `componentMap.ts` 挂 `Editor` / `UploadImg` / `UploadImgs` | 两个包写成 `peerDependencies` + `optional: true`，缺失时渲染占位 |

**实测发现一个真环，必须先断开再迁**：`sys:account ↔ ui-navigation`。

- `sys:account → ui-navigation`（2 条）：`account.ts` 引 `collectCatalogDrift`，
  `profileAccount.ts` 引 `type MenuRecord`。
- `ui-navigation → sys:account`（1 条）：`useMenuNavigation.ts` 引 `accountState` / `loadProfile`。

今天两者在同一个包里所以没人报；一旦拆成 `system-auth` 与 `ui-navigation` 就是包级 SCC。断法：
`MenuRecord` / `PermissionInfo` / `collectCatalogDrift` 是**会话权限契约**，随批次 2 下沉到
`ui-ports`（`ui-navigation` 只留目录装配与菜单树计算），`accountState` / `loadProfile` 同样下沉；
两个包都只依赖 `ui-ports`，环消失。这条必须写进 `feature-package-check` 的成环判据里（见 R2.1）。

`ui-compose ↔ ui-navigation` 实测**不成环**：只有单向 `ui-compose → ui-navigation`（2 条，
`RouteFallback.vue` 用 `MENUS_CHANGED_EVENT`）。该常量仍按原计划下沉 `ui-ports`，把这条边也去掉，
让 `ui-compose` 只依赖端口。

### 已知例外（必须写进台账，不是「顺便修掉」）

`ui-ports` 有三处**跨包相对路径**上行引用 `system/` 与 `common/infra/`（实测，行号按基线）：

| 位置 | 现在怎么写 | 拆包后改成 | 是否方向变化 |
| --- | --- | --- | --- |
| `host/index.ts:8` | `'../../../../system/system-auth/frontend/host/auth.ts'` | `@zjarlin/system-auth/port`（该包 `exports` 已有 `"./port": "./frontend/host/auth.ts"`） | 不变（仍是 `common → system`） |
| `host/index.ts:9` | `'../../../infra/config-center/shared/settings.ts'` | `@zjarlin/config-center/shared` | 变成 `common → common`（降级为同桶依赖） |
| `host/config.ts:3` | `'../../../infra/config-center/frontend/active.ts'` | `@zjarlin/config-center/active` | 同上 |
| `host/config.ts:4` | `'../../../infra/config-center/frontend/login.mjs'` | `@zjarlin/config-center/frontend/login.mjs`（`exports` 有 `"./frontend/*"`） | 同上 |

`DEFAULT_LOGIN_CONFIGURATION` 与 `DEFAULT_APP_CONFIG` 都归配置中心，**不搬进 `ui-ports`**：端口包只
持有端口契约与默认值的读取入口，默认值本体留在 `config-center`。

`host/index.ts` 里那条 `system-auth` 是本次唯一保留的 `common → system` 边（`HOST_AUTH` 端口实现）。
它本来就是这个方向，本次只是把相对路径换成具名入口，**不新增也不放大**。写进
`feature-package-check` 的例外台账时按「已知例外，允许 1 条」登记，并附本条说明的链接。

## 迁移批次（每批都能独立编译 + 独立验收）

| 批次 | 内容 | 风险 | 验收 |
| --- | --- | --- | --- |
| 0 | 就地删除死代码（hooks 6 个、`formRules`、`page.css` 的四处死规则、25 个零引用枚举、自依赖 peer） | 低 | `bun run test:naming`、`test:component-docs`、`node --test 'packages/common/ui-kit/tests/**/*.test.mjs'` |
| 1 | `ui-foundation`：`utils/*` + `types/*`。消费方只需把 `@ui-kit/utils/*`、`@ui-kit/types*` 改成 `@zjarlin/ui-foundation/*` | 低（纯函数与类型） | 同上 + `vue-tsc` |
| 2 | `ui-ports` + `ui-transport`：端口、内核插件、请求策略。宿主 `@ui-kit/di` 改为 `@zjarlin/ui-ports/di` | 中（装配入口变了） | 宿主 `bun run typecheck` + 浏览器冒烟 |
| 3 | `ui-theme` + `shell.css` 归还 `layout`；`ui-icon`、`ui-overlay`、`ui-data-view`、`ui-uploader`、`ui-editor`、`ui-map-picker`、`ui-demo-seed` | 中（组件路径变了，截图路径也要改） | `test:component-docs`、`ui/scripts/component-shots` |
| 4 | `ui-form-kit`、`ui-navigation`、`ui-compose` | 中 | 同上 + `test:page-symbols` |
| 5 | 迁出 `system-services`、`features/account`、`dict-tag`；`ui-kit` 只留装配壳 | 高（跨桶、跨域） | 全量：`bun run check`、`node studio/scripts/feature-package-check/cli.mjs` |

### 每批必须同步的六处（漏一处就是静默 404 或白屏）

1. `packages/*/package.json` 的 `exports` 与 `peerDependencies`（仓库内一律 `workspace:*`）。
2. 消费方的 import 说明符（本次共 256 个文件、126 个不同说明符；`@ui-kit/host` 130 个文件、`system-services/services` 61 个文件最大）。
3. `ui/vite.config.ts` 的 alias、`ui/tsconfig*.json` 的 `paths` 与 `files`、`ui/tsconfig.html-in-canvas.json` 的 `exclude`。
4. `studio/tsconfig.json` 的 `paths`（编辑器/Volar 只认这里）。
5. `studio/scripts/feature-package-check/aliases.mjs` 的 `DEFAULT_ALIASES` / `PACKAGE_PROVIDERS`，以及 `index.mjs` 的 `TREE_KIT_SCOPE` / `MENU_SEMANTIC_FILES` 路径常量。
6. `ui/scripts/component-shots/cases/catalog.mjs` 的 `out` 路径（35 条 `common/ui-kit` 硬编码）、`studio/scripts/component-docs/index.mjs` 的 `COMPONENT_DIRS`、`ui/package.json` 的 `test` glob 与 `prepare:studio-tests` 过滤器、`ui/test/pagination-total.test.mjs` 的相对路径。

## 实施记录

### 批次 0：就地删除死代码（2026-11-25 本机，已完成）

本批只删不搬，**没有任何消费方的 import 说明符变化**（git 里 `studio/packages/common/ui-kit` 之外的
文件在本次改动中为 0）。

| 项 | 动作 | 结果 |
| --- | --- | --- |
| `frontend/hooks/use{Icon,ScrollTo,NProgress,Now,Table,CrudSchemas}.ts` | 删除 | 672 行；`frontend/hooks/` 只剩 `useCache.ts`、`useForm.ts` |
| `frontend/utils/formRules.ts` | 删除 | 14 行；它唯一 import 的 `../host/i18n` 本就不存在（悬空引用），全仓 0 引用 |
| `frontend/utils/constants.ts` | 删 25 个零引用枚举 | 459 → 63 行，30 个导出 → 5 个（`CommonStatusEnum` 50 处、`InfraApiErrorLogProcessStatusEnum` 8、`SystemDataScopeEnum` / `SystemMenuTypeEnum` / `SystemUserSocialTypeEnum` 各 5） |
| `frontend/styles/page.css` | 删 4 处死规则（`.page-header`、`.page-header h1`、`.page-description`、`.table-toolbar` 与移动端 `.page-header h1`） | 66 → 31 行；保留 `.page-content-wrap > .el-card__body`（`ContentWrap`）、`.page-card`（`axios-configuration` 两个 SFC）、`.table-actions`（`scada-runtime` 的 `ProjectResources`） |
| `package.json` | 删 `./hooks/useCrudSchemas`、`./hooks/useTable` 两条失效导出；删自引用 peer `"@zjarlin/ui-kit": "workspace:*"` | peer 29 → 28 条；`./hooks/useForm` 与 `./hooks/*` 保留（`Search.vue` 走相对路径 `../../hooks/useForm`） |
| `README.md` | 去掉 `hooks/useTable` 描述 | 只留 `hooks/useForm` |

复核命令与输出（本机，2026-11-25）：

```bash
# 1) 被删模块已无任何 import（按说明符精确匹配，排除 node_modules）
cd /home/zjarlin/projects/water-treatment
grep -rn --include='*.ts' --include='*.tsx' --include='*.vue' --include='*.mjs' --include='*.mts' \
  -E 'ui-kit/(hooks|utils)/(useIcon|useScrollTo|useNProgress|useNow|useTable|useCrudSchemas|formRules)' \
  studio ui backend-ts | grep -v node_modules
# → 无输出（EXIT 0）

# 2) 25 个被删枚举逐名计数（此处是删除前的基线）
for n in UserTypeEnum PayChannelEnum TradeOrderStatusEnum BpmModelType ...; do
  grep -rn --include='*.ts' --include='*.vue' --include='*.md' --include='*.feature' -w "$n" \
    studio ui backend-ts | grep -v node_modules | grep -v 'ui-kit/frontend/utils/constants.ts' | wc -l
done
# → 25 个名字全部为 0（唯 1 次命中的 6 个来自本文档自身的枚举清单）

# 3) page.css 每个类名的真实使用点
for c in page-header page-description table-toolbar page-card page-content-wrap table-actions; do
  grep -rn --include='*.vue' --include='*.ts' -E "\b$c\b" studio ui | grep -v node_modules | grep -v 'styles/page.css'
done
# → page-header / page-description / table-toolbar：0 处；page-card / page-content-wrap / table-actions：在用的三处

# 4) 门禁与单测（全部 EXIT 0）
cd studio && node scripts/naming-check/cli.mjs
# → 通过：69 个包名 kebab-case，132 个标识目录名不含大写，35 个组件目录 kebab-case，
#   392 个组件文件 PascalCase，目录/文件/defineOptions 三处一致
node scripts/component-docs/index.mjs
# → 通过：33 个组件，32 个自带截图
node scripts/feature-package-check/cli.mjs
# → 通过：25 个页面包……组态 12 个包边界无问题……257 个测试文件都放在自己的 tests/ 目录
node scripts/frontend-architecture-check/cli.mjs
# → 通过：页面无类型/模型声明、无直连传输层（0 项）
node --test 'packages/common/ui-kit/tests/**/*.test.mjs'
# → 1..91 / # pass 91 / # fail 0

# 注意：本仓此刻有并行改动（分支 codex/fix-package-cycle，另有包在删/在并），
# naming-check 的「包数」与 feature-package-check 的「测试文件数」会跟着浮动
# （本机先后实测到 71/259 与 69/257 两组）。判据是这几个脚本的退出码与「通过」，
# 不要把这些计数当不变量写死进断言。

# 5) 宿主类型检查（两个 program 都 EXIT 0）
cd ui && ./node_modules/.bin/vue-tsc --noEmit
./node_modules/.bin/vue-tsc --noEmit -p tsconfig.pages.json
# 覆盖度核对：ui-tsc 的 --listFiles 里含 72 个 ui-kit 源文件、program 共 1759 个文件（不是空跑）
./node_modules/.bin/vue-tsc --noEmit --listFiles | grep -c 'studio/packages/common/ui-kit'   # → 72
```

批次 0 完成后的状态（当时）：`ui-kit` 是 **247 文件 / 16882 行**（基线 254 / 17997 减掉批次 0 的
7 文件、1115 行），`@zjarlin/ui-foundation` 等新包名还只存在于本文档。下一批是批次 1
（`ui-foundation`，纯函数与类型，风险最低）—— 已在下一节落地。

### 批次 1：`@zjarlin/ui-foundation`（2026-11-26 本机，已完成）

把 `utils/` 里与组件无关的 16 个文件、`types/` 的 4 个文件整体收拢成新包，按职责分八组。
`git mv` 迁移（保留 blame 历史）。说明符分两类改写：

- **HEAD 上 93 个文件**写的是旧别名（`git ls-tree -r HEAD` + 正则实测：ui-kit 里 6 个、
  其它功能包 87 个），直接换成新包说明符；
- 另有 ui-kit 内部的**相对引用**（`../../utils/is` 这类，不经过别名）改为新包入口。

改完后全仓 **118 个源文件**出现 `@zjarlin/ui-foundation`（ui-kit 24 个、其它功能包 93 个、
门禁别名表 1 个），旧路径不留转发层。

**落位**（`studio/packages/common/components/ui-foundation`）：

| 组 | 文件 | 旧位置 | 行 |
| --- | --- | --- | --- |
| `value/` | `is` `json` `blob` `id` `paging` | `utils/` | 118 / 11 / 18 / 4 / 20 |
| `style/` | `css` `color` `design` `insecure-asset` | `utils/` | 28 / 216 / 28 / 17 |
| `time/` | `format-time` | `utils/` | 397 |
| `file/` | `download` `logoFile` | `utils/` | 100 / 100 |
| `log/` | `logger` | `utils/` | 50 |
| `vue/` | `tsxHelper` `propTypes` | `utils/` | 16 / 24 |
| `enum/` | `constants` | `utils/` | 459 → 63（批次 0 已删 25 个零引用枚举） |
| `types/` | `index` `schema` `crud` `api` | `types/` | 3 / 157 / 58 / 16 |

加上 8 个 barrel `index.ts`（共 61 行）与 4 个迁来的测试（208 行），新包是
**35 文件 / 1507 行源码**；`ui-kit` 从 247 文件降到 **203 文件**。

**留在 ui-kit 的四个 utils 是判定结果，不是遗漏**：

| 文件 | 判据 |
| --- | --- |
| `utils/file-path.ts` | `resolveApiFileUrl` 要拼宿主注入的运行期 `apiBase` |
| `utils/devtools.ts` | 读配置中心 `infra_config.devtools` + 判超级管理员角色 |
| `utils/permission.ts` | `checkPermi` / `checkRole` 读 `system-auth` 的响应式会话 |
| `utils/dict.ts` | `setDictMap` 是 `system-dict` 的 Cordis 插件写、别的包读的共享状态 |

`frontend/types/*.d.ts`（`auto-imports` / `global` / `cordis-host` / `router-meta` / `vue-shims`）
同样留下：那些是全局声明增强，只由宿主 `include`，与组件同层才有意义。

**说明符改写**（HEAD 上 93 个文件用旧别名，改完 `grep` 旧说明符残留 0）：

| 旧 | 新 | 迁移前引用数 |
| --- | --- | --- |
| `@ui-kit/utils/format-time` | `@zjarlin/ui-foundation/time/format-time` | 43 |
| `@ui-kit/utils/constants` | `@zjarlin/ui-foundation/enum/constants` | 18 |
| `@ui-kit/utils/download` | `@zjarlin/ui-foundation/file/download` | 13 |
| `@ui-kit/utils/is` | `@zjarlin/ui-foundation/value/is` | 9 |
| `@ui-kit/utils/propTypes` | `@zjarlin/ui-foundation/vue/propTypes` | 5 |
| `@ui-kit/utils/{css,color,design,insecure-asset}` | `@zjarlin/ui-foundation/style/*` | 4 |
| `@ui-kit/utils/{json,blob,id,paging,logger,logoFile,tsxHelper}` | `@zjarlin/ui-foundation/{value,log,file,vue}/*` | 8 |
| `@ui-kit/types` | `@zjarlin/ui-foundation/types` | 15 |
| `@ui-kit/types/api` | `@zjarlin/ui-foundation/types/api` | 5 |

**别名四处登记**（漏一处就是「门禁绿了而宿主 404」）：

| 文件 | 新增条目 |
| --- | --- |
| `ui/vite.config.ts` | `'@zjarlin/ui-foundation/types'` → `.../frontend/types/index.ts`（精确，排在通配前）+ `'@zjarlin/ui-foundation'` → `.../frontend` |
| `ui/tsconfig.json` | `"@zjarlin/ui-foundation/types"` 与 `"@zjarlin/ui-foundation/*"` |
| `studio/tsconfig.json` | 同上，基准换 `packages/...` |
| `studio/scripts/feature-package-check/aliases.mjs` | `DEFAULT_ALIASES` + `PACKAGE_PROVIDERS` 各两条 |

精确条目必须在前：`@zjarlin/ui-foundation/types` 落到通配会被拼成 `frontend/types`，
Vite 依赖目录 `index.ts` 的隐式约定，`tsc` 则直接报「找不到模块」。

**依赖声明**（门禁规则 3）：`ui/package.json` 加
`"@zjarlin/ui-foundation": "file:../studio/packages/common/components/ui-foundation"`；
19 个功能包各加 `peerDependencies` + `peerDependenciesMeta.optional`。
补声明前门禁报 **92 项未声明**，补完为 0：

```bash
cd /home/zjarlin/projects/water-treatment
node studio/scripts/feature-package-check/cli.mjs 2>&1 | head -3
# 补声明前 → [feature-package-check] 不合格 92 项：
#   - @zjarlin/iot-alert-ui：使用了 @zjarlin/ui-foundation（... -> @zjarlin/ui-foundation/types），但 package.json 未声明（换宿主装不起来）
# 补声明后 → [feature-package-check] 通过：25 个页面包都是「一个功能一个包 + 装一个依赖就完备组装」
```

**清单与锁文件**：

- `ui-foundation/package.json`：`exports` 精确到 29 条（`.types` + `types/{schema,crud,api}` 逐文件 +
  `types/*` + 7 组各「barrel + 每文件」+ `package.json`）；
  4 个可选 peer（`vue` / `vue-types` / `dayjs` / `element-plus`，四个都也放进 `devDependencies`
  以便本包能独立 `tsc -p tsconfig.json`——与 `i18n` 同一条做法：peer 由宿主提供，dev 只为自己能编译）；
  `scripts.test` 与 `scripts.typecheck` 与 `tree-kit` 同形。
- `ui-kit/package.json`：删失效导出 `./types`、`./types/crud`、`./utils/{design,json,paging,logoFile}`；
  显式补回仍在本包的 `./utils/{file-path,devtools,permission,dict}` 四条；peer 加 `@zjarlin/ui-foundation`。
- 锁文件只有根 `bun.lock`（`ui/package-lock.json` 与 `studio/pnpm-lock.yaml` 已于 2026-11-28
  统一时删除）；本批改 `package.json` 后按「`bun install` 重生成根锁」，`pkg`/`link` 两条与 `tree-kit` 同形。
  **下面这句是当时（双锁时代）的做法，只作历史记录**：
  `ui/package-lock.json` 与 `studio/pnpm-lock.yaml` 用 `npm install --package-lock-only --offline` /
  `pnpm install --offline` 重生成。

**测试搬家**：`css` / `logger` / `logoFile` / `paging` 四个 `.mjs` 随源码进新包 `tests/`，
`ui/test/pagination-total.test.mjs:16` 的相对路径同步改；三处测试入口都加了新 glob
（`ui/package.json` 的 `test` 与 `prepare:studio-tests`、`studio/package.json` 的
`test:ui-foundation` 并挂进 `test` 链）。

**门禁的路径常量**：`studio/scripts/page-symbols/adapt.mjs:162,223` 硬编码的
`ui-kit/frontend/utils/download.ts` 已改到 `components/ui-foundation/frontend/file/download.ts`。
这两处不是静态检查而是「页面图元导出源码」的改写锚点——漏改不报错，只静默跳过宿主文件保存桥
（`download0` 的方法体不会被换成 `globalThis.scada.saveFile`）。

**顺带修掉两个只有独立 program 才暴露的类型问题**（原来靠宿主 `include` 顺带检查，从没被单独编译过）：

- `vue/propTypes.ts`：`verbatimModuleSyntax` 下 `VueTypeValidableDef` / `VueTypesInterface` /
  `CSSProperties` 必须是 `import type`；`static get style()` 补 `override`。
- `types/schema.ts`：`Recordable<T, K>` 的 `K` 加了 `extends string | number | symbol` 约束，
  否则 `Record<K extends null | undefined ? string : K, T>` 在泛型体里不满足 `Record` 的键约束。

复核命令与输出（本机，2026-11-26）：

```bash
cd /home/zjarlin/projects/water-treatment

# 1) 旧说明符残留（排除留在 ui-kit 的四个端口与 .d.ts）
grep -rn --include='*.ts' --include='*.tsx' --include='*.vue' --include='*.mjs' \
  -E '@ui-kit/(utils|types)/(is|json|blob|id|paging|css|color|design|insecure-asset|format-time|download|logoFile|logger|tsxHelper|propTypes|constants)' \
  studio ui backend-ts | grep -v node_modules
# → 无输出（仅 file-path / devtools / permission / dict 四个端口仍走 @ui-kit/utils/*）

# 2) 新包的独立类型检查（不借宿主 include）
cd studio/packages/common/components/ui-foundation && ./node_modules/.bin/tsc --noEmit -p tsconfig.json
# → EXIT 0（修掉 propTypes 的 import type 与 Recordable 键约束之前是 7 条错误）

# 3) 包内单测
cd studio && node --test 'packages/common/components/ui-foundation/tests/**/*.test.mjs'
# → 1..14 / # pass 14 / # fail 0
node --test 'packages/common/ui-kit/tests/**/*.test.mjs'
# → 1..96 / # pass 96 / # fail 0（批次 0 后是 91，本轮多出 5 条是因为并行改动）
# 注：第一次跑报了 1 条 ERR_MODULE_NOT_FOUND（ui-kit 的 node_modules 里还没有
#    @zjarlin/ui-foundation 软链），根 bun install 之后就绿了 —— 干净检出不会遇到。

# 4) 五个静态门禁（全部 EXIT 0）
node docs/tools/check-feature-docs.mjs
# → 通过：16 份规格/归档，结构、编号、证据与索引链接完整。
node studio/scripts/naming-check/cli.mjs
# → 通过：70 个包名 kebab-case，132 个标识目录名不含大写，35 个组件目录 kebab-case，
#   392 个组件文件 PascalCase，目录/文件/defineOptions 三处一致。
node studio/scripts/component-docs/index.mjs
# → 通过：33 个组件，32 个自带截图。
node studio/scripts/feature-package-check/cli.mjs
# → 通过：25 个页面包……组态 12 个包边界无问题……260 个测试文件都在自己的 tests/ 目录。
node studio/scripts/frontend-architecture-check/cli.mjs
# → 通过：页面无类型/模型声明、无直连传输层（0 项，例外台账 0 条）。

# 5) 宿主两个 program（都 EXIT 0）
cd ui && ./node_modules/.bin/vue-tsc --noEmit
./node_modules/.bin/vue-tsc --noEmit -p tsconfig.pages.json
```

**未做的部分**：批次 2–5。`system-auth ↔ ui-navigation` 的会话环、`ui-form-kit` 的
`import request` 直连、`system-demo` → `ui-demo-seed`、`components/` 按功能拆分都还没动。
本批只搬「零端口依赖的纯函数与类型」，`ui-kit` 仍是 203 文件，`components/` 全在它里面。

## 验收命令

```bash
# 0) 基线（本轮实跑证据）
cd studio && node --test 'packages/common/ui-kit/tests/**/*.test.mjs'
#   → 1..91 / pass 91 / fail 0（2026-11-25 本机）
cd .. && node studio/scripts/naming-check/cli.mjs
#   → 71 个包名 kebab、35 个组件目录、392 个组件文件全部一致
node studio/scripts/component-docs/index.mjs
#   → 33 个组件、32 个自带截图
node studio/scripts/feature-package-check/cli.mjs
#   → 25 个页面包、组态 12 个包边界无问题、259 个测试文件位置合规

# 1) 拆包后（每批都要跑）
node studio/scripts/feature-package-check/cli.mjs
node studio/scripts/naming-check/cli.mjs
node studio/scripts/component-docs/index.mjs
cd ui && bun run typecheck

# 2) 批次 5 完成后（需真实浏览器，182 TeamCity）
cd ui && bun run test && bun run build
bun run test:catalog
```

## 度量与回滚

- 拆包成功的判据：`@zjarlin/ui-kit` 的 `frontend/` 下不再有 `components/`、`system-services/`、`features/`，
  只剩 `di.ts` 与样式转发；`ui-foundation` / `ui-ports` 可以单独被一个「没有 Element Plus 的宿主」装上而不报错。
- 每批一个提交，commit message 前缀 `refactor(ui-kit-split):`；最后一批之前保持 `@zjarlin/ui-kit` 的旧导出可用
  （同一提交内加再导出，下一批删），这样单批回滚不需要同时回滚消费方。
