# code-studio CLI

The npm package is a repository launcher. It clones your selected Git remote's default
branch and invokes `studio/packages/cli/bin/code-studio.js`. It does not contain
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
./kotlin run -m "$APP_NAME"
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
```

`add app` reads the persisted mode. An old workspace without that file may initialize it with `--infra`; conflicting or mixed modes fail without changing scaffolds. Use `--dry-run` to inspect file changes. `doctor` also checks that Studio is a Git checkout. An explicitly supplied repository URL must match an existing checkout's `origin`; the CLI does not silently switch remotes. `--repo` remains a compatibility alias for `--studio-repo`. `--skip-studio` supports offline setup when invoking the repository entrypoint directly. Use `--database-url`, `--database-username`, and `--database-password` during `init` to persist the shared application database; without them the local file references `DB_JDBC_URL`, `DB_USERNAME`, and `DB_PASSWORD`.

## Yudao 管理后台初始化

`add app <name>` 默认同时生成 `apps/<name>/ui`：从已有 Yudao Vue 3 / Element Plus 管理壳提取的独立宿主工程，包含左上角图标和应用名称、侧栏、面包屑、页签、首页、设置抽屉，以及普通增删改查和左树右表两个示例。模板保留原 MIT 许可。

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

cd example-workspace/apps/example/ui
npm ci
npm run dev
```

也可以先运行 `init`，再运行 `add app example`。不带 `--app` 的 `init` 保持仅创建工作区的行为。以上选项同样适用于 `add app`；`--frontend none` 可只生成后端。`--dry-run` 预览生成文件，不安装依赖、不启动服务。模板由工作区中的 Studio checkout 提供，已有 checkout 需更新到包含此模板的版本。

配置分两层：

- `.code-studio/frontend.json` 保存 `init` 指定的默认值，后续应用继承；`add app` 的选项只影响本次应用。
- `apps/<name>/ui/app.config.json` 是宿主品牌与界面默认配置，包含 `title`、`logo`、`themeColor`、`basePath`、`apiBase`、`showTagsView`、`showFooter` 和 `footer`。设置抽屉支持浏览器个性化覆盖与恢复默认。

`--app-logo` 接受本地图标文件或 HTTP(S) / 站点绝对路径。本地文件会复制到宿主 `public/`；`init` 还保存到 `.code-studio/assets/`，后续创建不依赖原文件。图标、浏览器标题与侧栏名称使用同一份配置，非根路径部署也会应用 `basePath`。

两个示例在当前浏览器中保存演示记录，提供搜索、分页、表单校验和删除确认；树表支持分类维护和子树筛选。它们用于初始化后立即体验，尚未连接业务后端或认证系统。`apiBase` 为后续接入宿主 API 的统一配置入口；业务实体、Controller 和接口客户端应继续通过 Studio 元数据与 OpenAPI 生成链路接入。

前端模板只在新应用创建时复制，之后归宿主维护。重新 `init` 不覆盖已有页面和配置；再次创建同名应用或向非空应用目录生成会报错。平台本身不因此增加 Web 工作台构建或静态资源托管。

验证模板与生成器：

```shell
npm --prefix packages/cli test
# 在生成的 apps/<name>/ui 中执行
npm ci
npm run check
```

## 当前模块初始化边界

`add library <name>` 创建元数据贡献者骨架：模块配置、manifest、空 snapshot 和占位迁移。它不会自动创建业务实体、数据库表、业务 CRUD 接口或 Vue 页面。

`add app <name>` 创建开发宿主与管理后台壳。`dev <library>` 提供元数据编辑宿主，并未加载该库编译后的业务类；`sync` 物化 Kotlin 可编辑脚手架，不负责前端装配。模板中的两个示例仍为浏览器本地数据。

因此，创建成功、CLI 参数转发测试通过或前端构建成功，均不等于完整业务模块的端到端验收。完整验收必须从独立工作区和数据库开始，实际完成元数据定义、迁移、源码与客户端生成、宿主接入、后端启动，再在页面执行 CRUD 并核对数据库数据。

Yudao 前端还会初始化“系统管理”和“基础设施”菜单及公共页面：用户、角色、菜单、部门、岗位、字典、登录/操作日志、参数配置、文件/文件配置、API 访问/错误日志。页面原文件来自 `lib/system/*/ui`，生成到 `apps/<app>/ui/src/page-packages/`，来源清单随工程保存。默认 `app.config.json` 中 `dataMode: "api"`，请求配置的 `apiBase`，使用真实登录与后端服务。


### 初始管理员登录

```bash
code-studio init ./example --app example --admin-username owner --admin-password 'Example@2026'
code-studio add app console --admin-username owner --admin-password-env INITIAL_ADMIN_PASSWORD
```

`--admin-password-env` 从指定环境变量读取密码，不能和 `--admin-password` 同时使用。用户名默认 `admin`；未传密码时随机生成，仅在创建成功时输出一次。显式传入的密码不会回显。密码需至少 6 个字符，UTF-8 长度不超过 72 字节。

参数生成应用 `src/main/resources/db/migration/V20260702_170699__initialize_administrator.sql`，通过标准 Flyway 写入系统用户库并关联超级管理员角色。脚本只包含 BCrypt cost=12 摘要，不包含明文密码；摘要不会进入前端 `app.config.json` 或静态构建资源。初始迁移在历史用户种子之前运行，只在空用户表插入，已有用户与权限不会被此脚本重置。此历史版本用于新应用空库初始化；不要把它复制到已运行的数据库绕过迁移版本校验。

前端默认 `dataMode: "api"`，沿用 Yudao 的 `/system/auth/login`、权限、个人资料与退出接口。管理员参数同样适用于 `--frontend none`；账号属于后端用户库。初始化工作区不会修改已有应用迁移，重复创建应用拒绝覆盖；`--dry-run` 不写脚本，也不输出密码。

后端启动需要数据库及 JWT 环境配置，按生成的应用 README 操作。仅启动前端无法完成数据库登录，不提供免密或另建的预览认证服务。
