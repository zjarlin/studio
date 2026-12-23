# @zjarlin/login-ui · 登录页展示

本包是**独立的登录页展示能力包**，不是 `@zjarlin/ui-kit` 的子目录。`LoginPresentation.vue` 负责布局与品牌展示，`LoginSettings.vue` 提供配置编辑器，`LoginPage.vue` 是可直接挂载的路由页。

真实账号登录与验证码交互仍由 `@zjarlin/ui-kit` 的 `features/account/LoginForm.vue` 负责；本包只组合展示层与设置面板，不持有任何账号、密码、令牌或验证码状态。

## 入口

`package.json` 的 `exports` 就是宿主与 CLI 模板的唯一接入面：

| 子路径           | 内容                                                             |
| ---------------- | ---------------------------------------------------------------- |
| `.`              | `frontend/index.ts`，公开组件与配置契约的再导出                       |
| `./page`         | `LoginPage.vue`，路由页（可选 `initialAccount` 传入开发预览表单初值） |
| `./presentation` | `LoginPresentation.vue`，纯展示层，接收 `configuration` 与插槽   |
| `./cordis-plugin` | 市场条目 `login-ui/settings`，注册「登录页」设置页签              |
| `./di`           | `LoginMessagesCompiletimePlugin`，装载时把 `login.*` 词条并入宿主词表 |
| `./settings`     | `LoginSettings.vue`，可独立使用的编辑器                          |
| `./preview`      | `LoginPreviewDialog.vue`，可独立使用的预览弹窗                   |
| `./card`         | `LoginCard.vue`，可复用的登录卡片（账号/密码、可选多租户、通知/页脚插槽） |
| `./messages`     | `messages.ts`，登录页词条（扁平表，供 `./di` 与下游合并）          |
| `./export`       | `export.mjs`，把展示配置导出为可复用 JSON（内嵌本地图片）         |

插件在 `apply(ctx)` 里通过 `ctx.di.contribute(SettingsTabContribution, tab)` 贡献公开页签（`public: true`），自己组合编辑器与预览。设置抽屉用 `useAll(SettingsTabContribution)` 读同一张表，不依赖登录包；插件卸载后页签随之移除。

本包的登录页设置抽屉在 `frontend/settings-drawer/`，只是登录页的局部展示入口；管理后台的壳与顶栏设置抽屉归运行底座 `std-studio`（`packages/plugin-foundation/std-studio/frontend/plugins/layout/` 与 `plugins/settings/`），不再在 `@zjarlin/layout` 维护第二份壳。

独立使用（`app.use(LoginSettings)`、只挂一个 `.vue` 的 Preview.js 预览）时没有宿主装配，端口会退回「返回键名」。要看到中文，消费方在挂载前自己把词条交出去：

```ts
import { createStaticResolver, installServiceResolver } from '@zjarlin/cordis-ext/resolver'
import { createStaticI18nPort } from '@zjarlin/i18n/vue'
import { HOST_I18N } from '@zjarlin/i18n/shared'
import { loginMessages } from '@zjarlin/login-ui'

const port = createStaticI18nPort()
port.registerMessages(loginMessages)
installServiceResolver(createStaticResolver([[HOST_I18N, port]]))
```

`loginMessages` 与 `./di` 注册的是同一张表，不存在第二份文案。

组件里的文案统一 `import { t } from '@zjarlin/i18n/host'`，查的是宿主词表；`login.*` 由本包 `./di` 的 `LoginMessagesCompiletimePlugin` 在 `after-app` 阶段 `registerMessages()` 并入 —— 比市场条目的 `final` 阶段早，登录页首帧就是中文。包内不再保留自己的查表函数（`frontend/i18n.ts` 已删除）：那样会绕开 `appConfig.locale`，切换语言后登录页永远停在构建期中文。

## 配置与预览

`login` 的部署默认值来自后端运行期配置（`infra_config` 中 `category='ui'`、`config_key='login'`），缺失时使用 `DEFAULT_LOGIN_CONFIGURATION`。编辑器修改 `settings.login`；设置中心把已登录用户的偏好序列化到后台，并按应用与身份缓存到浏览器。未登录时仅写匿名缓存。恢复默认使用部署值。登录页右上角可直接打开这个页签；应用内的预览使用禁用的示例表单，不创建真实登录表单。

| 字段                                        | 作用                                           |
| ------------------------------------------- | ---------------------------------------------- |
| `layout`、`panelPosition`                   | 左右分栏或居中卡片，以及分栏时的表单位置       |
| `backgroundType`、`backgroundColor`         | 渐变、纯色或图片背景及其底色                   |
| `backgroundImage`、`backgroundOverlay`      | 背景图片与 0–1 的暗色遮罩强度                  |
| `heroTitle`、`heroDescription`、`heroImage` | 欢迎标题、可选说明和配图；留空不占位           |
| `formTitle`、`formDescription`              | 登录表单的标题和说明                           |
| `showBrand`、`showHero`                     | 显示应用标识、欢迎区域                         |
| `showTenant`、`rememberAccount`             | 提供多租户登录选项（勾选后显示租户编号）和记住账号选项 |
| `showThemeToggle`                           | 显示主题切换按钮                               |
| `showFooter`、`footer`                      | 显示独立的登录页脚                             |

默认值、类型和字段校验统一在 `@zjarlin/config-center` 的 `login.mjs` / `login.d.mts` 中定义（`config-center` 已把它收进内置 normalizer，宿主不需要再传 `normalizers.login`）。修改编辑器应同时遵守该契约。「恢复登录页默认」仅恢复当前应用的登录页默认值；抽屉底部的恢复默认按钮恢复整个应用设置。

「导出配置」下载归一化后的平铺登录展示 JSON，可作为 CLI 的 `--login-config` 文件复用。同源本地图片会按部署前缀读取并转为 data URL，换目录、换应用时无需复制图片；已有 data URL 和 HTTP(S) 图片地址保持不变。导出兼容 CLI 的单张 5 MB 图片上限；图片不可访问、格式不支持或过大时会显示错误，不下载残缺配置。导出内容不包含账号、密码、令牌、验证码状态或验证码安全设置。

## 图片与扩展插槽

背景图片和欢迎配图复用应用图标的文件校验：支持 SVG、PNG、JPEG、WebP、ICO，单张最大 1 MB，成功解码后才替换当前图片。上传内容以 data URL 保存；项目中的资源路径和 HTTP(S) 图片地址也可在配置中声明，项目相对路径自动使用部署前缀。

`LoginPresentation` 接受 `configuration` 和可选的 `embedded` 属性，暴露以下插槽：

| 插槽      | 用途                                         |
| --------- | -------------------------------------------- |
| 默认插槽  | 放置真实登录表单或预览表单                   |
| `hero`    | 替换欢迎区域正文与配图，接收 `configuration` |
| `footer`  | 替换页脚内容，接收 `configuration`           |
| `actions` | 在主题按钮旁添加页面操作，例如设置入口       |

组件支持浅色、深色、移动端布局和减少动态效果偏好。嵌入预览会禁用主题切换按钮，避免预览操作修改全局主题。

## 源码维护

源头就是本包，宿主不再持有副本（CLI 模板改为依赖 `@zjarlin/login-ui`）；改这里所有宿主同时生效，宿主导出面见 `package.json` 的 `exports`（`./page`、`./presentation`、`./settings`、`./preview`、`./messages`、`./export`）。

包内引用 `@zjarlin/config-center` 的配置契约时**必须走相对源码路径** `../../../common/infra/config-center/frontend/login.mjs`（从 `frontend/` 回到 `packages/` 后进入 `common/config-center`），因为 `studio/node_modules` 不保证存在，裸包名在 `node --test` 下解析不到。

验证包括 `bun run --cwd studio/packages/biz/login-ui test`、生成应用的完整类型检查，以及登录页与设置预览的浏览器工作流。
