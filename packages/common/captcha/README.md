# 本地滑块验证码

宿主直接依赖 `@zjarlin/captcha` 即可由 `./di` 发现 `CaptchaCompiletimePlugin`。登录表单通过 `@zjarlin/captcha/shared` 的 `CaptchaService` 取得弹窗。出题、换题、过期及位置比较均在浏览器内完成，不需要 HTTP、后端配置或图片资源。移除宿主的直接依赖即不装配插件。

该交互不是服务端防刷或身份认证机制。完成事件无参数，不签发凭证，也不改变账号服务的安全策略。用法与验收见 [AGENTS.md](AGENTS.md)。
