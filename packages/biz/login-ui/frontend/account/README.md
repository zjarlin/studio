# 账号会话与个人中心

宿主负责登录页、会话持久化、权限加载和 API 生命周期。个人中心界面来自 `packages/system/system-user/frontend/views/Profile/PersonalCenter.vue`，通过属性注入资料、翻译和保存操作，不依赖旧宿主的 Form、Cropper 或用户 Store。

`@zjarlin/system-auth/session` 是请求客户端与路由共用的低层会话入口。所有数据模式都通过现有后端 `/system/auth/login` 使用账号密码登录，只接受真实访问令牌，不提供免密入口或独立本地认证。旧版空会话、演示标记与本地认证标记均失效；旧版未声明模式的后端令牌保持兼容。密码仅用于本次登录请求，不进入浏览器存储。

`profileAccount.ts` 从 `/system/user/profile/get` 和 `/system/auth/get-permission-info` 加载真实个人资料与权限，并只依赖宿主配置、请求端口与只读会话修订号；个人中心源码图元不再闭包账号令牌、菜单声明同步或 Vite 虚拟 catalog。`account.ts` 继续负责登录、退出、菜单声明同步和宿主权限刷新，登录完成后才进入应用。`dataMode` 仅影响业务演示数据，认证、个人资料与权限端点始终由请求边界发送到 `apiBase`，不回退本地集合。会话切换立即清空旧资料，并阻止尚未结束的旧请求覆盖新身份。退出调用 `/system/auth/logout`；退出失败保留会话并显示错误，401 表示会话已失效并清除本地状态。

个人资料页直接装配 `profileAccount.ts`。个人资料更新只提交昵称、邮箱、手机、性别和头像；账号、权限等身份信息以服务端返回值为准。密码修改调用 `/system/user/profile/update-password`，当前密码和新密码不写入浏览器存储。

头像选择先在浏览器校验并返回预览和原始文件；保存资料时调用 `/infra/file/upload` 上传原始文件，取得文件服务地址后再更新资料，遵循服务端头像地址约束。服务端返回的相对头像地址按 `apiBase` 拼接，确保 `/infra/file/content/{id}` 经过 `/admin-api` 网关。

`LoginForm.vue` 提供独立账号密码表单，`showTenant` 默认关闭；开启后表单显示“多租户登录”复选项，勾选才显示租户编号并按该租户登录（留空提示输入），不勾选则不提交租户。`rememberAccount` 默认允许展示“记住账号”；浏览器仅按应用保存用户名，不保存密码或验证码证明。页面布局负责品牌与标题。验证码重试和取消保留表单输入，实际登录尝试结束后清空密码。

`@zjarlin/login-ui/card`（`LoginCard.vue`）是面向宿主登录入口的可复用登录卡片：账号/密码、默认租户与可选的“多租户登录”切换、提交态与错误提示由卡片统一处理；`login` 回调接收 `{ user, tenant, password }`，`#header` 与 `#footer` 插槽用于品牌标题、匿名继续或预览等宿主扩展，`labels` 可覆盖文案与校验提示。底座的独立登录页与 SCADA 运行登录门共用这一个组件。

登录页不预取服务端验证码配置。宿主在编译时装入 `@zjarlin/captcha` 后，表单通过 `CaptchaService` 显示离线滑块；完成只触发账号登录，不会生成 `captchaVerification` 或本地会话。仅在认证 API 明确返回 `1002000004` 时，再加载 `ServerCaptcha.vue` 请求服务器自己的验证；同一表单后续重试直接使用服务器验证，不重复本地交互。`captcha.mjs` 只用于这条 Anji 兼容路径。

挑战过期、检查失败后需获取新挑战；关闭、刷新和卸载会取消请求，并拒绝迟到响应。滑块支持鼠标、触摸和方向键，点选按 310×155 原图换算手机坐标，也可用方向键及空格选择。crypto-js 是兼容已有服务端 ECB 协议所需的唯一额外运行依赖，不复制旧验证码组件的图标和样式依赖。

验证：在模板目录运行 `node --test packages/common/ui-kit/frontend/features/account/*.test.mjs`；从 CLI 生成完整工程后运行 `bun run check`。个人资料图元还要在真实 Canvas 内验收骨架、真实资料、更新后强制重读、密码修改、头像 multipart 上传、会话修订号变化时清空旧资料，并断言无外网请求和 console/pageerror。
