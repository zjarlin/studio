# @zjarlin/login-ui · 登录页展示

本包是**独立的登录页展示能力包**，不是 `@zjarlin/ui-kit` 的子目录。`LoginPresentation.vue` 负责布局与品牌展示，`LoginSettings.vue` 提供配置编辑器，`LoginPage.vue` 是可直接挂载的路由页。

真实账号登录与验证码交互仍由 `@zjarlin/ui-kit` 的 `features/account/LoginForm.vue` 负责；本包只组合展示层与设置面板，不持有任何账号、密码、令牌或验证码状态。

## 入口

`package.json` 的 `exports` 就是宿主与 CLI 模板的唯一接入面：

| 子路径           | 内容                                                             |
| ---------------- | ---------------------------------------------------------------- |
| `.`              | `frontend/index.ts`，公开组件与配置契约的再导出                       |
| `./page`         | `LoginPage.vue`，路由页（宿主懒加载挂载，不传 props）            |
| `./presentation` | `LoginPresentation.vue`，纯展示层，接收 `configuration` 与插槽   |
| `./settings`     | `LoginSettings.vue`，宿主注入给 `SettingsDrawer` 的「登录页」页签 |
| `./preview`      | `LoginPreviewDialog.vue`，宿主注入给 `SettingsDrawer` 的预览弹窗  |
| `./messages`     | `messages.ts`，登录页词条（由宿主 locales 合并）                  |
| `./export`       | `export.mjs`，把展示配置导出为可复用 JSON（内嵌本地图片）         |

`./settings` 与 `./preview` 之所以走 `@ui-kit/host` 的组件端口，是因为 `SettingsDrawer` 属于共享壳：它需要「登录页」页签，但不能 import 功能包，否则 `ui-kit ← login-ui` 成环。

## 配置与预览

`login` 是应用默认配置的一部分：默认值来自后端运行期配置（`infra_config` 里 `category='ui'`、`config_key='login'`，值是 JSON 字符串），拿不到时回落到 `DEFAULT_LOGIN_CONFIGURATION`。运行时通过 `settings.login` 读取和修改，沿用应用的本地偏好保存机制 —— 用户改过的值存浏览器，恢复默认回到后端下发值。登录页右上角设置按钮直接打开登录页设置；进入应用后，可从设置抽屉的「登录页」页签编辑并打开预览。预览使用禁用的示例表单，不创建登录表单实例。

| 字段                                        | 作用                                           |
| ------------------------------------------- | ---------------------------------------------- |
| `layout`、`panelPosition`                   | 左右分栏或居中卡片，以及分栏时的表单位置       |
| `backgroundType`、`backgroundColor`         | 渐变、纯色或图片背景及其底色                   |
| `backgroundImage`、`backgroundOverlay`      | 背景图片与 0–1 的暗色遮罩强度                  |
| `heroTitle`、`heroDescription`、`heroImage` | 欢迎文案和配图；分栏未配图片时显示默认中性插画 |
| `formTitle`、`formDescription`              | 登录表单的标题和说明                           |
| `showBrand`、`showHero`                     | 显示应用标识、欢迎区域                         |
| `showTenant`、`rememberAccount`             | 显示租户输入和记住账号选项                     |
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

包内引用 `@zjarlin/config-center` 的配置契约时**必须走相对源码路径** `../../../common/config-center/frontend/login.mjs`（从 `frontend/` 回到 `packages/` 后进入 `common/config-center`），因为 `studio/node_modules` 不保证存在，裸包名在 `node --test` 下解析不到。

验证包括 `node --test frontend/export.test.mjs`、生成应用的完整类型检查，以及登录页与设置预览的浏览器工作流。
