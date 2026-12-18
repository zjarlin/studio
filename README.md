# Code Studio

Code Studio 是一套可复用的前端与 Node 侧能力包集合：由 Avue 元数据、约定文件、
路由与 OpenAPI 元数据驱动的运行时 CRUD，不需要中央 Studio 进程或数据库。
面向用户的页面归属各宿主应用自己的 Vue 3 前端。

需要 Node.js 22+ 与 **bun 1.4.5**（唯一包管理器与运行器），以及 PostgreSQL 或 SQLite（由宿主后端使用）。

> **2026-11-27：Kotlin 半边已整体移出本仓。** `lib/` 下的源码与迁移、
> Amper 装配（`project.yaml` / `libs.versions.toml` / `build-config/` / `kotlin` 脚本）
> 一并删除，本仓只剩 `packages/*` 与 `migrations/*`。其中两样 TS 侧真在用的东西先搬再删：
> 组态求值运行时 → `plugins/std-plugin-scada/packages/evaluator/`（SCADA 业务包由插件自持），
> 运行期迁移 → `migrations/{postgres,sqlite}/<原 lib 之后的相对路径>`。
> 需要 Kotlin 契约时读 okm-lib 镜像（`http://192.168.31.250:8000/zjarlin/okm-lib.git`）。

## 以子模块方式引入

没有脚手架 CLI，也没有工程生成器：宿主仓库把 Studio 作为 `studio/` 子模块加入。
不从元数据生成任何东西，因此没有 `init`/`add app`/`generate` 步骤要执行。

```shell
git submodule add http://192.168.31.250:8000/zjarlin/code-studio.git studio
```

宿主随后：

- 在 `package.json` 里按 `file:../studio/packages/<bucket>/<name>` 声明它要装的功能包
  （前端页面包与 Node 侧 `backend/` 由同一份依赖决定），
- 在 `vite.config.ts` / `tsconfig.json` 里把源码别名指到那些包
  （见 `scripts/feature-package-check/aliases.mjs` 的 `DEFAULT_ALIASES`），
- 自己负责数据库连接、认证与 HTTP 装配 —— 本仓只提供功能包，不提供可执行的服务端。

宿主在配置的 API 前缀下（默认 `/admin-api`）暴露业务端点，其中包括用于元数据驱动
CRUD 的 `/admin-api/runtime-crud/**`。宿主的 Vue 应用负责导航、页面与静态资源交付。

## 元数据资源

元数据以 Avue 原生配置的形式存放在 `runtime_resource(code, definition)` 中：`code` 是资源名，`definition` 保存 Avue 配置对象，其中包含业务 `table`（例如 `code=simulator` 配 `table=iot_simulator`）。前端在运行时按这些配置渲染表格与表单，因此业务页面不携带手写的表格或表单代码。CRUD 由 `packages/system/system-runtime-crud/backend` 用 ts-grm 的 `Db` 执行参数化读写，只支持 PostgreSQL 与 SQLite。不从元数据编译任何东西：没有构建期元数据代码生成器，构建也不会连接元数据库。

## 开发与生产

数据库连接、凭据与部署形态都归宿主，本仓不读任何环境变量。宿主按自己的方式提供
`DATABASE_URL`（PostgreSQL）或 SQLite 文件路径；不要把生产凭据提交到仓库。

宿主不运行 Studio 元数据服务：业务页面是 `runtime_resource` 行，由应用界面渲染；
CRUD 通过 `packages/system/system-runtime-crud/backend` 执行。

## 升级

升级就是普通的子模块指针移动；没有用于快进或重新初始化的 CLI。

```shell
git -C studio fetch origin
git -C studio checkout origin/main
git add studio && git commit -m "chore: bump studio"
```

先推送 Studio 的提交，再推送宿主的 gitlink（`studio/scripts/verify-submodule-pin.sh` 会强制这一点）。把仓库迁移到另一台主机是 `git -C studio remote set-url origin <url>` 加上更新 `.gitmodules`。

宿主的数据库把所有内容存进一个 schema 和一张迁移历史表（`flyway_schema_history`，
`@zjarlin/flyway-ts` 的兼容层按同一表名读写）。运行时资源存放在
`runtime_resource(code, definition)`；其 definition 就是 Avue 配置，因此渲染与 CRUD
都不需要生成源码。PostgreSQL 与 SQLite 都支持；跨应用的中央目录不属于运行时的一部分，
构建也从不连接元数据库。

## 子模块约定

消费方按包引入，没有 Amper 模块清单可注册 —— Studio 自己也没有 `apps/` 目录：

```json
{
  "dependencies": {
    "@zjarlin/system-user-ui": "file:../studio/packages/system/system-user",
    "@zjarlin/system-file-ui": "file:../studio/packages/system/system-file",
    "@zjarlin/iot-assembly-ui": "file:../studio/packages/biz/iot/iot-assembly"
  }
}
```

一个功能包内部分 `shared/`（契约与纯函数）、`backend/`（Cordis 插件、路由、服务、
模型）、`frontend/`（Vue 页面与组件）。宿主装哪个包就得到哪块能力，不需要再登记
模块或写生成配置；`package.json` 的 `exports` 就是它对外暴露的全部入口。

Studio 不附带元数据库、代码生成器或源码生成构建插件。针对已有表的运行时 CRUD
由 `packages/common/infra/runtime-crud` 的 `backend/` 提供（受信后端登记 Avue 配置；
浏览器页面来自同包的 `frontend/`），且只支持 PostgreSQL 与 SQLite。

## 仓库开发

要求 Node.js 22 或更新版本，以及 **bun 1.4.5**。

```shell
bun install --frozen-lockfile     # 依赖清单只有 bun.lock，不再有 pnpm-lock.yaml
bun run test
bun run typecheck
```

`bun.lock` 在本仓是**已提交的文件**（约 `231 KB`，sha `cf6132f1…`），它同时服务两种形态：
在宿主仓库（water-treatment）里 studio 是 submodule，依赖由**根的** `bun.lock` 解析，
进 `studio/` 安装会被 `preinstall` 拦住；studio 单独检出（`zjarlin/studio`）时本目录
就是工作区根，CI 读的正是这份 `bun.lock`（`--frozen-lockfile`）。所以它**不在**
`.gitignore` 里，也不要手动删。

机器上还没有 bun：在宿主仓库（water-treatment）里 `bash scripts/ensure-bun.sh` —— 它读根
`package.json` 的 `packageManager`，装不上就退镜像，顺带补 PATH。studio 单独检出时没有那个
脚本（它住在宿主侧），用等价的一行：

```shell
curl -fsSL https://bun.sh/install | bash -s "bun-v1.4.5"
echo 'export PATH="$HOME/.bun/bin:$PATH"' >> ~/.bashrc   # zsh 用户写 ~/.zshrc
```

镜像慢就直连 npmmirror 的官方二进制（与 GitHub release 同一份 zip）：
`https://registry.npmmirror.com/-/binary/bun/bun-v1.4.5/<平台>.zip`，
解出来的 `<平台>/bun` 丢进 `~/.bun/bin/` 即可。

CI（`.github/workflows/ci.yml`）用 `oven-sh/setup-bun@v2` 装同一个版本，只跑一条
TS/Node 流水线（`bun run test:openapi-workbench && bun run typecheck`）。
`packages/*` 通过宿主的 Vite/tsconfig 路径以源码形式部署；没有 npm 发布流水线。

几点硬约束（违反的症状都很隐蔽，详见宿主 [ui/AGENTS.md](../ui/AGENTS.md) 的「依赖安装」）：

- `bunfig.toml` 的 `linker = "hoisted"` 不能改：isolated 布局下 studio 包的传递依赖全部 TS2307。
- 双 TypeScript：`typescript@6.0.3` 供 `vue-tsc` / `@typescript-eslint` 的 JS API，
  `@typescript/native`（`npm:typescript@7.0.2`，精确版本）只提供 `node_modules/.bin/tsc` 的
  7.0.2 原生 tsgo。包内 `typecheck` 脚本因此写 `tsc`（= `.bin/tsc` = TS 7），不写 `bun x tsc`
  —— 后者在同时声明两个包时解析有歧义，且找不到可执行文件时**退出码仍是 0**。
- 裸 `bun test` 会绕过 `package.json` 的脚本（可能在失败时仍退出 0），一律 `bun run test`。
- 不要用 `bun dedupe`：会降级无关依赖且不写回锁文件。

## 目录结构

- `packages/{biz,system,common}`：全部能力包，按业务、系统、公共三类划分；
  每个包内再分 `shared/` / `backend/` / `frontend/`。
- `migrations/{postgres,sqlite}`：运行期迁移 SQL（`<原 lib 之后的相对路径>`）。
  `lib/` 退役时把这批文件搬到这里，宿主的
  `backend-ts/migrations/platform/` 是它们的逐字节副本，两仓由
  `backend-ts/tests/database/platform-migrations-parity.test.ts` 钉住一致。
- `packages/common/infra-backend/entity-model`：实体声明（`EntityDefinition` 纯数据）
  与 DI 贡献点，宿主据此注册 ts-grm 模型。
- `packages/system/system-api`：运行时 LSI 契约（路由/契约快照、校验规则）与
  `/admin-api/**` 协议适配。没有独立的开发宿主模块：接口在运行时从 `/v3/api-docs`
  读取，导入页面/接口库后在画布上绑定。
- `packages/system/system-runtime-crud`：运行时元数据 CRUD 的**后端**（参数化读写，ts-grm）；
  渲染侧在 `packages/common/infra/runtime-crud`。一个界面页面就是一行
  `runtime_resource(code, definition)`，其 `definition` 是 Avue 原生 `option`。只支持 PostgreSQL 与 SQLite。
- `build-tools`：**已于 2026-11-13 移除**，与整条代码生成链一并删除
  （`source-generation`、`dto-analysis`、`web-ui`）。不要在这里重新引入编译器插件。
- `packages/common/cli`：**已于 2026-11-14 移除**，与工作区脚手架 CLI
  （`init` / `add app` / `generate pipeline`）、其管理端外壳与桌面宿主模板，以及 npm 发布流程一并删除。
- `packages/common/infra-backend/openapi-workbench`：与框架无关的 OpenAPI 检查与 TypeScript 生成工具。
- `packages/common/infra-ui/permission-meta`：Vue 3 构建期 `v-meta` 收集器，产出树形权限元数据文件，并把稳定 id 注入运行时的 `v-permission-meta` 指令。
