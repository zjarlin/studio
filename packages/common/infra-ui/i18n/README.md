# `@zjarlin/i18n`

扁平键国际化能力包。词条表、宿主 i18n 端口契约、vue-i18n 适配，以及把它自注册进
Cordis 启动序列的 `CompiletimePlugin`。

只做「键 → 译文」与「把端口发布给宿主」：不承载业务词条文件，也不决定宿主语言。
Agent 使用指南与坑位清单见 [AGENTS.md](./AGENTS.md)。

## 为什么它单独成包

词条原先住在 `@zjarlin/ui-kit`（`frontend/locales/*` + `shared/i18n.ts`）。三个症状逼着它独立：

1. **环**：ui-kit 的组件要文案，功能包的插件要 `registerMessages`，而端口契约在 ui-kit 里 ——
   `ui-kit → 功能包 → ui-kit`。
2. **换宿主就得抄一遍**：建 vue-i18n、`flatJson`、发布端口、`cordisValue` 投影，
   漏一处症状都极其隐蔽（漏 `flatJson` 词条变回键名，漏 `cordisValue` 功能包装载即抛错）。
3. **两套 setter**：壳里一套模块级注入、宿主里一套端口绑定，同一张页面在两种入口下读到不同实现。

现在是：契约与表在 `shared/` 与 `frontend/messages/`，装配在 `frontend/di.ts` 自注册，
宿主只剩一句 `import '@zjarlin/i18n/di'`。ui-kit **不保留转发层**。

## 入口

| 入口 | 内容 |
| --- | --- |
| `@zjarlin/i18n` / `/host` | `t`、`useI18n`、`getLocale`、`createTranslator` |
| `@zjarlin/i18n/shared` | `HOST_I18N`、`HostI18nPort`、`LocaleMessages` |
| `@zjarlin/i18n/messages` | `messages`、`configureMessages`、`mergeMessages`、`copyMessages`、`t` |
| `@zjarlin/i18n/messages/page` | ui-kit 组件通用词条（`common.*` / `action.*` / `cropper.*`）；**已并进 `messages` 的 defaults**，只有需要单张表时才直接引它 |
| `@zjarlin/i18n/messages/*` | 单张表（`zh-CN`、`account`） |
| `@zjarlin/i18n/vue` | `createVueI18n`、`createStaticI18nPort`、`VueI18nInstance`、`VueI18nPort` |
| `@zjarlin/i18n/flatten` | `flattenMessages`（纯函数，`.mjs` + `.d.mts`） |
| `@zjarlin/i18n/di` | `I18nCompiletimePlugin`（`@Single(CompiletimePlugin)`，`phase='before-app'`） |
| `@zjarlin/i18n/cordis-host` | `ctx.get('host:i18n')` 的模块增强（`.d.ts`，只由宿主 tsconfig include） |

## 最小用法

```ts
// 页面
import { useI18n } from '@zjarlin/i18n/host'
const { t } = useI18n()

// 组件带兜底
import { createTranslator } from '@zjarlin/i18n/host'
const tr = createTranslator()
tr('cropper.modalTitle', '头像上传')

// 功能包装载时并入自己的词条（嵌套词条先摊平）
import { flattenMessages } from '@zjarlin/i18n/flatten'
ctx.get('host:i18n').registerMessages(flattenMessages(messagesZhCN, 'example'))
```

## 宿主侧要做的唯一一件事

**一句都不用写。** 宿主 `ui/src/main.ts` 的第一句静态 import 是 宿主真实注册模块（`ui/src/host/registrations.ts`），
它为每个直接依赖包的 `exports['./di']` 生成一句副作用 import —— 宿主的 `package.json` 里有
`@zjarlin/i18n`，这一句就存在，`@Single(CompiletimePlugin)` 在模块求值期自己登记。
宿主 `src/` 里没有插件清单文件，也**不要**为 i18n 加一行（新增能力包同理）。

之后 `getAll(CompiletimePlugin)` 自带 i18n：`before-app` 建实例并发布 `host:i18n`，
`vue-app` 就绪时 `app.use(i18n)`。宿主不创建 vue-i18n、不 `bindInstance`、不维护词条。

**`./di` 必须在 `new InversifyUi()` 之前被 import**：`@Single` 在模块求值时登记，
桥接只读构造那一刻的表；顺序反了插件静默消失，症状只有「词条全是键名」。

## 依赖

- 运行期：`@deepseek-ai/cordis`、`@zjarlin/cordis-ext`
- peer：`vue-i18n`（**版本要与宿主一致**，本仓钉 `9.10.2`）、`@zjarlin/config-center`（optional）

`vue-i18n` 版本错配的症状是 `Export named 'create' not found`（`@intlify/shared` 双份），
不是类型错误 —— 装机时先对齐宿主 `ui/package.json` 的那个精确版本。

## 验证

```bash
cd studio/packages/common/infra-ui/i18n && bun test tests          # 18 pass / 0 fail
cd studio/packages/common/infra-ui/i18n && bun x tsc --noEmit -p tsconfig.json
cd ui && bun x --no-install vue-tsc --noEmit -p tsconfig.json && bun run test
```
