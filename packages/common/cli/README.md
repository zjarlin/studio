# code-studio CLI

## Desktop pipeline (experimental)

Run `code-studio generate pipeline <app> --target desktop` to create a native
Electron host and a separate `.teamcity-<app>-desktop` settings directory.
Repeat `--target web` to generate both targets. Existing files are preserved.
This supplies the packaging pipeline and local object-storage provider; selected
optional modules must provide SQLite migrations before their desktop builds can
pass. Default generated apps include SQLite system schemas and initialization;
older apps without application SQLite migrations are rejected before mutation.
The target currently requires source infrastructure because the local
provider has not yet been released in the published platform artifacts.
See [desktop requirements and build steps](templates/desktop/README.md).

Maintainers can run `JAVA_HOME=<native-jdk> node scripts/verify-desktop.mjs` from
this CLI directory to build and launch the macOS fixture installer. It exercises
the packaged JVM, SQLite read/write and renderer, not the full business runtime.
For a real application's packaged resources, use
`node scripts/verify-generated-backend.mjs --resources <resources> --credentials <private-json>`.
This verifies captcha/password login, permissions, CRUD, local attachments and
restart persistence with a fresh SQLite database. The private JSON contains the
generated administrator's `username` and `password`. This verifier and SQLite
scaffold tests require Node 22.13+.
Add `--upgrade-resources <new-version-resources> --upgrade-version <flyway-version>`
to verify migration and data preservation between two built application versions.

## Repository launcher

The npm package is a repository launcher. It clones your selected Git remote's default
branch and invokes `studio/packages/common/cli/bin/code-studio.js`. It does not contain
the scaffolding implementation, templates, module paths, or frontend assets.
Those stay in their owning repositories and change independently. Host Vue
pages do not require publishing the launcher again.

`upgrade` fast-forwards the checkout to the remote default branch, then starts
the updated initializer in a new process. Normal commands use the current
checkout without fetching. A submodule can retain a reproducible commit while
explicit upgrades advance it; the npm version is never a Studio Git tag.

`code-studio` initializes a Kotlin Toolchain workspace by cloning Code Studio into `studio/`, then scaffolds application-owned metadata contributors. Initialization idempotently registers the Studio modules and Kotlin Toolchain plugins, installs the root Kotlin wrapper and catalog when absent, and creates ignored local database settings, a versioned generation target profile, and IDE-editable source templates under `.code-studio/templates`. The cloned `studio/AGENTS.md` is the workspace development contract; the CLI does not generate a duplicate copy. Existing template changes are preserved.

Infrastructure mode is stored in `.code-studio/infrastructure.json`. The initial default is `source`: applications get a runnable shell and `lib/<name>-lib`. Shared runtime, platform and system libraries remain under `studio/lib`; they are not copied into empty `lib/infra` modules. Application metadata and dependencies select the capabilities the application needs.

`published` creates only the application shell and `lib/<name>-lib`. It imports `site.addzero:platform-bom` plus all 40 platform artifacts from the dependency catalog, including CRUD, runtime starters, RBAC, file storage, dictionaries, cache, scheduled jobs, OpenAPI, captcha, logs, messaging, OAuth, tenancy, Studio integration, and PostgreSQL or MinIO object storage. The version is a CLI-pinned `yyyy.MM.dd` value unless `--platform-version` is supplied. Published contributors are readable in Studio but remain dependency-owned and cannot be edited by the application.

When the workspace has no applications, `init` creates the shared IntelliJ run configuration `Code Studio - 创建应用`. Reload the Kotlin Toolchain project after creating the first application; the creator then disappears and the application gets its normal `运行模块 <name>` entry.

The IDE creator requires Node.js 22 or newer and the IntelliJ Node.js plugin. The equivalent terminal command is `code-studio add app <name>`.

```shell
APP_NAME="demo"
STUDIO_GIT_URL="http://192.168.31.250:8000/zjarlin/code-studio.git"
export CODE_STUDIO_PORT="8080"
export DB_JDBC_URL="jdbc:postgresql://127.0.0.1:5432/$APP_NAME"
export DB_USERNAME="postgres"
export DB_PASSWORD="postgres"

# No changes needed below.
WORKSPACE_DIR="$HOME/Desktop/$APP_NAME"

mkdir -p "$WORKSPACE_DIR"
cd "$WORKSPACE_DIR"
npx --yes code-studio@latest init . --yes --studio-repo "$STUDIO_GIT_URL"
npx --yes code-studio@latest add app "$APP_NAME"
./kotlin run -m backend
```

Set `APP_NAME`, `STUDIO_GIT_URL`, and the connection settings before running the block. The repository URL can point to GitLab, GitHub, or any other Git host over HTTPS or SSH; the CLI uses your existing Git credentials. Create a PostgreSQL database with the same name as `APP_NAME`; the workspace directory and application module also use that name. Open `WORKSPACE_DIR`, not `studio/`, in IntelliJ IDEA with the Kotlin Toolchain plugin enabled. If IDEA reports that modules have no SDK, configure the Project SDK with a locally installed JDK 21 and reload the project.

There is no default clone address. New checkouts require `--studio-repo` or `CODE_STUDIO_STUDIO_REPOSITORY_URL`; npm package repository metadata is informational only. Existing workspaces reuse `studio`'s `origin`, including during `upgrade`. To move to another host, update that remote first; Git submodules also need their `.gitmodules` URL updated. No CLI release is needed when the hosting address changes.

Infrastructure modes:

```shell
npx code-studio@latest init --yes --studio-repo "$STUDIO_GIT_URL" --infra source
npx code-studio@latest init another-workspace --studio-repo "$STUDIO_GIT_URL" --infra published --platform-version 2026.08.28
```

Additional commands:

```shell
npx code-studio add library identity/users
npx code-studio dev identity/users
npx code-studio refresh identity/users
npx code-studio sync identity/users
npx code-studio package demo
npx code-studio generate frontend demo --models notice post
```

`add app` reads the persisted mode. An old workspace without that file may initialize it with `--infra`; conflicting or mixed modes fail without changing scaffolds. Use `--dry-run` to inspect file changes. `doctor` also checks that Studio is a Git checkout. An explicitly supplied repository URL must match an existing checkout's `origin`; the CLI does not silently switch remotes. `--repo` remains a compatibility alias for `--studio-repo`. `--skip-studio` supports offline setup when invoking the repository entrypoint directly. Use `--database-url`, `--database-username`, and `--database-password` during `init` to persist the shared application database; without them the local file references `DB_JDBC_URL`, `DB_USERNAME`, and `DB_PASSWORD`.

`--preset none|iot` (default `none`) applies only to `init --app` and `add app`. The `iot` preset adds the optional IoT assembly to the generated application: `iot`, `impl-iot-ktor`, the Modbus/S7/Sixin/Xunrao protocol drivers, `protocol-reader`, and `system-area` dependencies, plus matching contributor `requires`. Protocol, business rules and Ktor lifecycle stay in the IoT libraries; device simulators are deployed separately as ProtoForge. A default `none` application stays free of IoT dependencies.

Model and DTO authoring now uses Studio's PostgreSQL editing API. Legacy `add model` / `add dto` commands fail explicitly and do not write files. New modules contain a manifest and initialization migration, without `metadata.json`. Builds and CI read PostgreSQL through JDBC; configure `METADATA_DB_JDBC_URL/USERNAME/PASSWORD/SCHEMA`. `refresh` only installs explicit metadata migrations; it no longer exports a snapshot.

`generate frontend <app> --models <modelCode...>` calls the running application's Studio API (`--studio-url`, default `http://127.0.0.1:48081`) to materialize Vue pages under the application's `src/views/<ClassName>` and the menu Flyway migration; it rejects any application whose configured frontend source directory is not that app's own `src/views`. The application must be running with Studio enabled.

`package <app>` runs `kotlin package -f executable-jar`, verifies the module is `jvm/app`, and writes the artifact's absolute path to `.run/<app>-artifact.path`.

Deployment is not per-application: `add app` writes thin wrappers `scripts/deploy.sh`, `scripts/bootstrap.sh` and `scripts/host-deploy.sh` that call the platform kit `studio/scripts/deploy` (release engine, compose, site template, env templates). Flat workspaces no longer get a second `docker-compose.yml` inside `backend/` or the pipeline directory; `legacy` workspaces keep their application-local compose for compatibility. `APP_RUNTIME` in the runtime `.env` selects `compose` (kit owns the containers) or `systemd` (a host unit owns the app); `NGINX_MODE` selects `managed` (kit renders the site) or `external` (the application owns its site config).

## Yudao 管理后台初始化

`add app <name>` 默认生成**仓库根**的 `backend/`（JVM 宿主）与 `ui/`（Yudao Vue 3 / Element Plus 管理壳）：`ui` 是唯一管理端，包含左上角图标和应用名称、侧栏、面包屑、页签、首页、设置抽屉，以及普通增删改查和左树右表两个示例。模板保留原 MIT 许可。

布局由 `.code-studio/layout` 决定：

| 布局 | 应用模块 | 前端 | 流水线目录 |
| --- | --- | --- | --- |
| `flat`（新工作区默认） | `backend/` | `ui/` | 仓库根 `.teamcity-<app>-backend` / `-frontend` |
| `legacy`（旧工作区） | `apps/<app>/` | `apps/<app>/ui/` | `apps/<app>/.teamcity-<app>/` |

`init --layout flat|legacy` 只在创建时生效；已有工作区以磁盘上的 `.code-studio/layout`、或存在 `apps/` 目录为准。平铺布局下伴生业务库放 `lib/<name>`（与 `studio/lib` 同构，便于以后下沉），可复用的前端放 `studio/packages/`、后端放 `studio/lib/`。

可以一步初始化工作区与应用：

```shell
npx code-studio@latest init example-workspace \
  --studio-repo "$STUDIO_GIT_URL" \
  --app example \
  --app-title "示例管理后台" \
  --app-logo ./brand.svg \
  --theme-color '#409eff' \
  --ui-base / \
  --api-base /admin-api

cd example-workspace/ui
npm ci
npm run dev
```

也可以先运行 `init`，再运行 `add app example`。不带 `--app` 的 `init` 保持仅创建工作区的行为。以上选项同样适用于 `add app`；`--frontend none` 可只生成后端。`--dry-run` 预览生成文件，不安装依赖、不启动服务。模板由工作区中的 Studio checkout 提供，已有 checkout 需更新到包含此模板的版本。

配置分两层：

- `.code-studio/frontend.json` 保存 `init` 指定的默认值，后续应用继承；`add app` 的选项只影响本次应用。
- `ui/.env` 只放**构建期**变量：`VITE_APP_ID`、`VITE_BASE_PATH`、`VITE_API_BASE`、`VITE_DATA_MODE` 与兜底 `VITE_APP_TITLE`。它们决定存储命名空间、产物资源路径与请求基址，改完必须重新构建。
- 品牌与界面默认值（`title`、`logo`、`themeColor`、`locale`、`showTagsView`、`showFooter`、`footer`、`login`、`devtools`）写进应用模块的 `db/migration/V20261112_200000__runtime_configuration_seed.sql`（`infra_config`，`category='ui'`）与对应的 SQLite 迁移，由后端匿名端点 `GET <apiBase>/system/app-config` 下发。改这些值不必发版，等一个缓存窗口（默认 60 秒）即可。设置抽屉支持浏览器个性化覆盖与恢复默认。
- `devtools` 控制「个性化设置 → 开发者工具」入口：生产构建也能打开 Vue DevTools 排查线上问题，默认 `{"enabled": true, "roles": ["super_admin"]}`，实现见 `packages/common/devtools`；`enabled: false` 可整段关闭。

`--app-logo` 接受本地图标文件或 HTTP(S) / 站点绝对路径。本地文件会复制到宿主 `public/`；`init` 还保存到 `.code-studio/assets/`，后续创建不依赖原文件。图标与侧栏名称取自运行期配置（种子迁移里的 `logo`），浏览器标签页标题在 `main.ts` 里按下发值设置，非根路径部署由 `VITE_BASE_PATH` 决定。

两个示例在当前浏览器中保存演示记录，提供搜索、分页、表单校验和删除确认；树表支持分类维护和子树筛选。它们用于初始化后立即体验，尚未连接业务后端或认证系统。`VITE_API_BASE` 为后续接入宿主 API 的统一配置入口；业务实体、Controller 和接口客户端应继续通过 Studio 元数据与 OpenAPI 生成链路接入。

前端模板只在新应用创建时复制，之后归宿主维护。重新 `init` 不覆盖已有页面和配置；再次创建同名应用或向非空应用目录生成会报错。平台本身不因此增加 Web 工作台构建或静态资源托管。

验证模板与生成器：

```shell
npm --prefix packages/common/cli test
# 在生成的 ui/ 中执行
npm ci
npm run check
```

## 当前模块初始化边界

`add library <name>` 创建元数据贡献者骨架：模块配置、manifest 和占位迁移。它不会自动创建业务实体、数据库表、业务 CRUD 接口或 Vue 页面。

`add app <name>` 创建使用现有数据库、安全和系统用户模块的 Ktor 应用（`backend/`）及 Yudao 管理后台壳（`ui/`）。`dev <library>` 提供元数据编辑宿主，并未加载该库编译后的业务类；`sync` 物化 Kotlin 可编辑脚手架，不负责前端装配。模板中的两个示例仍为浏览器本地数据。

因此，创建成功、CLI 参数转发测试通过或前端构建成功，均不等于完整业务模块的端到端验收。完整验收必须从独立工作区和数据库开始，实际完成元数据定义、迁移、源码与客户端生成、宿主接入、后端启动，再在页面执行 CRUD 并核对数据库数据。

Yudao 前端还会初始化“系统管理”和“基础设施”菜单及公共页面：用户、角色、菜单、部门、岗位、字典、登录/操作日志、参数配置、文件/文件配置、API 访问/错误日志。页面通过显式 `@zjarlin/*` 依赖直接消费 `packages/system/system-*` 的 `/pages` 导出；页面锚点产生默认菜单，界面配置覆盖默认值，不复制页面、不生成菜单 SQL。默认 `VITE_DATA_MODE=api`，请求 `VITE_API_BASE`，使用真实登录与后端服务。


### 初始管理员登录

```bash
code-studio init ./example --app example --admin-username owner --admin-password 'Example@2026'
code-studio add app console --admin-username owner --admin-password-env INITIAL_ADMIN_PASSWORD
```

`--admin-password-env` 从指定环境变量读取密码，不能和 `--admin-password` 同时使用。用户名默认 `admin`，支持 1–30 位字母、数字、`_`、`.`、`@`、`-`；与既有非管理员种子账号重名时会在写文件前拒绝。未传密码时随机生成，仅在创建成功时输出一次。显式传入的密码不会回显。密码需至少 6 个字符，UTF-8 长度不超过 72 字节。

参数生成应用 `src/main/resources/db/migration/V20260702_170699__initialize_administrator.sql`，通过标准 Flyway 写入系统用户库并关联超级管理员角色。脚本只包含 BCrypt cost=12 摘要，不包含明文密码；摘要不会进入前端配置或静态构建资源。初始迁移在历史用户种子之前运行，只在空用户表插入，已有用户与权限不会被此脚本重置。此历史版本用于新应用空库初始化；不要把它复制到已运行的数据库绕过迁移版本校验。

前端默认 `dataMode: "api"`，沿用 Yudao 的 `/system/auth/login`、权限、个人资料与退出接口。管理员参数同样适用于 `--frontend none`；账号属于后端用户库。初始化工作区不会修改已有应用迁移，重复创建应用拒绝覆盖；`--dry-run` 不写脚本，也不输出密码。


初始化会读取平台版本化的 `.code-studio/target-profile.json` 生成默认语义配置；重复 `init` 只升级旧版未修改的空配置，保留自定义宿主配置。

后端启动需要数据库及 JWT 环境配置，按生成的应用 README 操作。仅启动前端无法完成数据库登录，不提供免密或另建的预览认证服务。

### 登录页配置与验证码

`init --app` 和 `add app` 支持 `--login-config <json-file>`、`--login-layout <split|centered>`、
`--login-background <file|url>`、`--login-background-color <#rrggbb>`、`--login-hero-image <file|url>`、
`--login-title <text>`。优先级是显式参数、配置文件、工作区默认值；单次 `add app` 不修改工作区默认值。

```bash
code-studio init my-workspace --app demo --app-title "应用管理" \
  --login-config ./login.json --login-background ./background.webp
```

登录页设置面板可选择并预览背景和宣传图，调整左右分栏/居中、表单位置、文字、遮罩以及品牌、宣传区、租户字段、记住账号、主题切换和页脚组件。
“记住账号”只保存用户名，不保存密码。界面修改是当前浏览器偏好；导出 JSON 后用 `--login-config` 初始化项目，或把配置写进生成工程的运行期配置种子（`infra_config` 的 `ui.login`）才是应用默认值。
配置文件格式示例：

```json
{
  "layout": "split",
  "panelPosition": "right",
  "backgroundType": "gradient",
  "backgroundColor": "#0b1730",
  "backgroundOverlay": 0.25,
  "showBrand": true,
  "showHero": true,
  "showTenant": false,
  "rememberAccount": true,
  "formTitle": "账号登录"
}
```

配置文件中的本机图片相对该文件解析，命令行图片参数相对执行目录解析。初始化会将图片保存到 `.code-studio/assets`，每个应用复制到 `ui/public`；删除原始图片后仍可 `add app`。支持 SVG、PNG、JPEG、WebP、ICO，每张不超过 5 MB。界面导出的内嵌图片同样落地到资源文件。

验证码复用原 Yudao/Anji 的 `/system/captcha/get`、`/system/captcha/check` 和 `/system/auth/login`，不会另建认证服务。
前端先读取匿名 `/system/captcha/config`，由后端决定是否必填；个人外观偏好不能关闭安全校验。
生成宿主默认 `CAPTCHA_ENABLED=true`、`CAPTCHA_TYPE=blockPuzzle`，类型也可设为 `clickWord`。
配置接口不可用时登录显示错误并允许重试。验证码凭证一次性使用，密码错误后必须重新验证。

验证码图片中的水印由服务端绘制，默认使用 `--app-title`（未设置时使用应用 ID）。`init --app` 和 `add app` 可用 `--captcha-watermark "自定义文案"` 覆盖，`--captcha-watermark ""` 隐藏。生成位置是应用的 `src/main/resources/config/common.yaml` → `app.captcha.waterMark`；运行时 `CAPTCHA_WATERMARK` 环境变量优先，空值同样隐藏。更改后重启后端并刷新验证码生效，不依赖浏览器个性化设置。

### 从数据库元数据补齐部署文件

```sh
code-studio generate pipeline example --studio-url http://127.0.0.1:48081
```

也可设置 `STUDIO_URL`；需要认证时通过 `STUDIO_TOKEN` 传入令牌。CLI 调用 Studio 的应用列表和预览 API，数据库中的应用代码必须与模块名一致。部署编译由服务端负责，CLI 仅写入 `.teamcity-<app>/` 下缺失的文件，保留已有的 Compose、Nginx、DSL 和人工文件；数据库读取或编译失败时直接报错，不回退到固定模板。未指定 Studio 地址时仍可使用离线初始化模板。

应用元数据配置 `pipeline.frontend` 后，部署编译器同时生成 `nginx.conf` 和 Compose 的 `web` 服务。宿主提供 `APPLICATION_ARTIFACT`、`APPLICATION_FRONTEND_ARTIFACT`、`PORT` 与 `WEB_PORT`；服务默认只监听本机。API 使用元数据的路径前缀；根前缀应用默认通过 `/backend/` 代理，宿主可以首次生成后调整路径映射。生成后应提交文件；再次运行只补缺失项，更新现有部署配置由维护者明确编辑。
