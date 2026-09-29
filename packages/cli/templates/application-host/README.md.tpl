# {{APPLICATION_ID}}

此应用使用现有 Ktor、Koin 和 starter 装配。`DatabaseStarter` 执行应用及用户库的 `classpath:db/migration` 迁移；登录复用用户库的 `/admin-api/system/auth/login`，不包含独立认证服务。

运行前设置 `DB_JDBC_URL`、`DB_USERNAME`、`DB_PASSWORD` 和至少 32 字符的 `JWT_SECRET`，然后从工作区根目录执行 `./kotlin run -m {{MODULE_NAME}}`。这些环境变量用于运行时；`.code-studio/local.yaml` 仍是元数据工具的数据源配置，不会自动注入运行时。

默认监听 `127.0.0.1:48080`；可通过 `HOST`、`PORT` 和 `API_PREFIX` 调整。`KTOR_ENV` 支持 `dev`、`prod`，两种环境均启用访问令牌、接口权限校验和滑块验证码。可通过 `CAPTCHA_ENABLED`、`CAPTCHA_TYPE` 调整验证码策略；登录页读取服务端 `/system/captcha/config` 决定验证流程。

初始化管理员的迁移面向新数据库，位于历史用户种子之前。已有数据库不会被自动重置；不要修改已执行的迁移或为初始化账号自动开启乱序迁移。用户库仍含历史示例用户数据，应在正式上线前通过独立、可审查的迁移进行治理。

验证码图片水印默认跟随初始化时的应用名称，可用 CLI `--captcha-watermark "自定义文案"` 指定。运行时 `CAPTCHA_WATERMARK` 优先于 `src/main/resources/config/common.yaml` 中 `app.captcha.waterMark` 的默认值；设为空字符串可隐藏水印。水印由现有验证码服务绘制，修改配置后重启后端并刷新验证码生效，浏览器外观偏好不会改变服务端水印。

开发环境通过现有 `StudioStarter` 启用元数据能力，生产环境默认关闭，可用 `STUDIO_ENABLED` 调整。功能代码放在伴生库；应用入口仅负责宿主配置和 starter 生命周期。
