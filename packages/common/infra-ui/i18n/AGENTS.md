# i18n Agent 使用指南

`@zjarlin/i18n` 是 studio 的**词条与翻译能力包**：扁平键词条表、宿主 i18n 端口契约、
vue-i18n 适配，以及把它自注册进 Cordis 启动序列的 `CompiletimePlugin`。

一句话判据：**只做「键 → 译文」与「把端口发布给宿主」，不承载业务词条文件，也不决定宿主语言。**

## 职责边界

- **管**：扁平键词条表（整串键，如 `'iotAssembly.states.RUNNING'`）、`host:i18n` 端口契约、
  vue-i18n 实例装配、翻译门面（`t` / `useI18n` / `createTranslator` / `getLocale`）、
  嵌套词条摊平（`flattenMessages`）、自注册插件（`./di`）。
- **不管**：某个业务域的文案内容（在功能包自己的 `messages.ts`，装载时 `registerMessages()` 并入）、
  宿主想用哪种语言、路由与菜单名、Element Plus / Vant 自带语言包、
  服务端返回的报错文案（那是后端契约，不是词条）。
- **不转发**：`@zjarlin/ui-kit` 不再导出任何 i18n 符号（`./shared/i18n`、`./locales`、
  `./locales/*` 三个 export 已删除）。同一个符号有两条 import 路径时，两处会各自演进，
  最后症状是「页面的 `t` 与宿主绑定的 `t` 是两份表」——
  与 `@ui-kit/utils/tree` → `@zjarlin/tree-kit` 是同一条政策：**不保留转发层**。
- **不 import `@zjarlin/plugin-market`**：那会让 `i18n → plugin-market → ui-kit → i18n` 成环
  （类型边也算边）。装进 Vue 应用这一步改走 Cordis 原生 `inject: ['vue-app']`。

## 真实依赖入口

`package.json` 的 `exports` 是唯一契约，跨包一律按包名写，不写深层相对路径：

| 入口 | 内容 | 谁用 |
| --- | --- | --- |
| `.` / `./host` | 页面门面：`t`、`useI18n`、`getLocale`、`createTranslator` | 页面、功能包、ui-kit 组件 |
| `./shared` | `HOST_I18N` 键、`HostI18nPort`、`LocaleMessages` 三个类型/常量 | 需要绑定端口或无 Vue 的宿主 |
| `./messages` | `messages`、`configureMessages`、`mergeMessages`、`copyMessages`、`t` | 宿主装配、单测、截图夹具 |
| `./messages/page` | ui-kit 组件通用词条（`common.*` / `action.*` / `cropper.*`…） | 需要单独叠加组件词条的宿主 |
| `./messages/*` | 单张表：`./messages/zh-CN`、`./messages/account` | 需要原始表的测试与投影脚本 |
| `./vue` | `createVueI18n`、`createStaticI18nPort`、`VueI18nInstance` / `VueI18nPort` | 宿主装配、截图夹具、独立预览 |
| `./flatten` | `flattenMessages`（`.mjs` + `.d.mts`，纯函数） | 功能包装载时摊平嵌套词条 |
| `./di` | `I18nCompiletimePlugin`（`@Single(CompiletimePlugin)`） | 宿主的依赖发现器显式 import |
| `./cordis-host` | `ctx.get('host:i18n')` 的全局模块增强（`.d.ts`） | 只由消费方 tsconfig `include` |

运行期依赖只有 `@deepseek-ai/cordis` 与 `@zjarlin/cordis-ext`；
`vue-i18n` 与 `@zjarlin/config-center` 是 **peerDependencies**（`config-center` 标 optional），
由宿主提供实现。

## 最小使用

### 页面里翻译（最常见）

```ts
import { useI18n } from '@zjarlin/i18n/host'

const { t } = useI18n()          // 与宿主 `@/hooks/web/useI18n` 同形
t('common.confirmTitle')
```

`useI18n` 也由宿主 Vite 的 AutoImport 提供（`ui/vite.config.ts` 里
`{ '@zjarlin/i18n/host': ['useI18n'] }`），`<script setup>` 里可以不写 import。
模板里写 `$t('...')` 走 vue-i18n 的 `globalInjection`，与此处同一份词表。

### 组件里带兜底文案

```ts
import { createTranslator } from '@zjarlin/i18n/host'

const tr = createTranslator()
tr('cropper.modalTitle', '头像上传')   // 宿主词条优先，缺词条用第二个参数
```

用途是「组件被单独搬到别的宿主时也不能露出键名」。缺词条时 `translate()` 返回键名本身，
`createTranslator()` 据此回落到组件内置文案 —— 两个函数的分工不要混。

### 功能包装载时并入自己的词条

```ts
// packages/biz/<feature>/frontend/cordis-plugin.ts
import { flattenMessages } from '@zjarlin/i18n/flatten'

apply(ctx) {
  const i18n: HostI18nPort = ctx.get('host:i18n')
  i18n.registerMessages(flattenMessages(messagesZhCN, 'example'))
}
```

嵌套词条必须摊平：端口契约只认扁平键。整串键既能被 `t()` 直接查到，也能被
`flatJson: true` 的 vue-i18n 重新展开成嵌套结构供 `tm()` 取子树。

### 无 Vue 的宿主（截图夹具、单页预览、`node --test`）

```ts
import { createStaticI18nPort } from '@zjarlin/i18n/vue'

installServiceResolver(createStaticResolver([[HOST_I18N, createStaticI18nPort()]]))
```

别自己写 `(key) => key`：那样截图里会露出 `pageHost.selectIcon` 这种未翻译键
（历史上真出过）。`createStaticI18nPort()` 与真实宿主共用同一段默认查表顺序。

## 生命周期与装配

`I18nCompiletimePlugin`（`./di`）分两段，`phase = 'before-app'`：

1. **建实例 + 发布端口**：读 `host:configuration` 的 `appConfig.locale` → `configureMessages()`
   清掉上一轮业务键 → `createVueI18n()` → `root.di.bindInstance(HOST_I18N, port, { cordisValue: v => v })`。
2. **装进 Vue 应用**：`root.plugin({ name: 'host/i18n-vue-install', inject: ['vue-app'], apply })`
   在 `vue-app` 就绪时 `app.use(i18n)`。**不 `await`** —— 等依赖的 fiber 不会真的等，
   写 `await` 只会让人误以为这里同步。

`dependsOn = [ConfigurationCenterCompiletimePlugin]`：语言来自运行期配置，没它就读不到。

### 三条会静默出错的约束

1. **`cordisValue` 必须原样返回端口。** 默认投影是 `{ value }`，而功能包写
   `ctx.get('host:i18n').registerMessages(...)`；投影错了就在 `apply` 阶段抛「不是函数」。
2. **`./di` 必须在 `new InversifyUi()` 之前 import。** `@Single` 在模块求值时写全局登记表，
   桥接只读构造那一刻的表；顺序反了插件静默消失、没有任何报错，症状只有「词条全是键名」。
   `tests/di.test.ts` 用 `bun` 子进程把这条钉成了断言。
3. **`host:i18n` 只有一个归属。** 键名固定 `Symbol.for('host:i18n')`，由本包 `shared/index.ts` 定义。
   改名的后果是 `ctx.get('host:i18n')` 与 `resolveService(HOST_I18N)` 各自拿不到东西，
   而且没有编译错误。

## 三张内置词条表

| 表 | 文件 | 用途 |
| --- | --- | --- |
| 壳词条 | `frontend/messages/zh-CN.ts` | 应用壳：导航、页签、设置、系统菜单名 |
| 账号词条 | `frontend/messages/account.ts` | `account.*`：登录、验证码、个人中心 |
| 组件通用词条 | `frontend/messages/page.ts` | ui-kit 组件的 `common.*` / `action.*` / `cropper.*` / `error.*` |

`defaults = { ...page, ...zhCN, ...account }` —— **三张表全部并进模块级 `t()`**。
三表键集**互不重叠**，`tests/messages.test.ts` 守着 —— 重叠会让「谁盖住谁」取决于拼装顺序。

`page` 曾**故意不在 defaults 里**，只叠在 `createVueI18n` 的默认 `translate` 上
（`pageMessages[key] ?? shellTranslate(key)`）。那是线上事故的根因：`@ui-kit/host` 的
`message.confirm()` 走模块级 `t()`，同一张页面里的正文走 `useI18n()`，于是确认框标题与按钮
显示 `common.confirmTitle` / `common.ok` / `common.cancel` 而正文是中文。**不要恢复这个分层**：
判据是「`t()` 能看到的内置词条 = 宿主端口能看到的内置词条」，`tests/messages.test.ts` 现在
逐键对账 `t()` / `createStaticI18nPort()` / `createVueI18n()` 三者。

另有一条同类约束：内置表里**不允许「既是叶子又是前缀」的键**（如 `settings.menuMode`
与 `settings.menuMode.side`）。`flatJson` 会打 `Ignore object flatten` 并让 `te()/tm()/rt()`
查不到子树，`tests/messages.test.ts` 也守着它。那组键已改名为 `settings.menuModeLabel`。

`copyMessages()` 是必需的：`flatJson: true` 会**就地**把扁平键展开成嵌套对象，
直接把 `messages` 交出去，第一次 `createI18n` 之后模块里的表就变嵌套了，
`t('settings.title')` 再也查不到 —— 症状是「刷新后有一半文案变回键名」。

## 验证

```bash
cd studio/packages/common/infra-ui/i18n
bun test tests                              # 18 pass / 0 fail
bun x tsc --noEmit -p tsconfig.json         # 退出码 0
```

消费方（都要跟着回归）：

```bash
cd ui && bun x --no-install vue-tsc --noEmit -p tsconfig.json
cd ui && bun x --no-install vue-tsc --noEmit -p tsconfig.pages.json
cd ui && bun run test
cd studio && node scripts/feature-package-check/cli.mjs
cd studio && node --test scripts/page-symbols/tests/source-aliases.test.mjs
```

## 包级 tsconfig 的两条坑（别重复踩）

- **只收本包文件**。把 `../config-center` / `../cordis-ext` 的源码一起 include，
  会让 `@deepseek-ai/cordis` 出现两份模块身份，`ctx.get` / `ctx.provide` 全报「不存在」，
  而报错指向**别人的文件**。
- **`frontend/types/**` 不从本包 include**。那是全局增强（`declare module '@deepseek-ai/cordis'`），
  与跨包源码同处一个 program 时同样是双模块身份问题。只有宿主 `ui/tsconfig.json` include 它，
  与 ui-kit 的 `frontend/types/cordis-host.d.ts` 完全同一条约定。
