# {{APPLICATION_ID}}

此应用使用现有 Ktor、Koin 与 starter 装配。`DatabaseStarter` 执行应用及伴生业务库的 `classpath:db/migration` 迁移；登录复用用户库的 `/admin-api/system/auth/login`，不包含独立认证服务。

## 目录归属

- `{{MODULE_NAME}}/`：唯一 JVM 宿主（本模块），只放宿主配置与 starter 生命周期。
- `lib/<name>/`：应用伴生业务库，与 `studio/lib` 同构，便于以后下沉到平台。
- `ui/`：唯一 Vue 管理端。
- `scripts/`：应用专属脚本；通用脚本下沉到 `studio/`。

## 运行时环境变量

运行前设置 `DB_JDBC_URL`、`DB_USERNAME`、`DB_PASSWORD` 和至少 32 字符的 `JWT_SECRET`，然后从工作区根目录执行 `./studio/kotlin run -m {{MODULE_NAME}}`。

默认监听 `127.0.0.1:48080`；可通过 `HOST`、`PORT`、`PUBLIC_BASE_URL` 和 `API_PREFIX` 调整。`KTOR_ENV` 支持 `dev`、`prod`：开发默认关闭令牌与 REST 权限校验，生产默认开启。

## 验证码

可通过 `CAPTCHA_ENABLED`、`CAPTCHA_TYPE`、`CAPTCHA_AES_ENABLED`、`CAPTCHA_WATER_MARK` 等变量调整。登录页读取服务端 `/system/captcha/config` 决定验证流程。

验证码图片水印默认跟随初始化时的应用名称，可用 CLI `--captcha-watermark "自定义文案"` 指定。运行时变量名是 **`CAPTCHA_WATER_MARK`**（不是 `CAPTCHA_WATERMARK`），它优先于 `config/common.yaml` 中 `app.captcha.waterMark` 的默认值；设为空字符串可隐藏水印。

## Studio 元数据

开发环境通过 `StudioStarter` 启用元数据能力；生产同样安装 Studio 路由，访问控制交给宿主登录态（`STUDIO_LOGIN_ONLY`）与 `STUDIO_EDITABLE_CONTRIBUTORS`。

`code-studio` 的构建与 refresh 需要元数据库连接（`.code-studio/local.yaml` 或 `METADATA_DB_JDBC_URL` / `METADATA_DB_USERNAME` / `METADATA_DB_PASSWORD` / `METADATA_DB_SCHEMA`）；这些只服务元数据工具，不会注入运行时。

## 管理员

初始化管理员的迁移面向新数据库，位于历史用户种子之前。已有数据库不会被自动重置；不要修改已执行的迁移，也不要为初始化账号自动开启乱序迁移。
