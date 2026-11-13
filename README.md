# Code Studio

Code Studio is a reusable backend and frontend library set for Amper projects: runtime CRUD driven by Avue metadata, convention files, routes, and OpenAPI metadata, without a central Studio process or database. User-facing pages belong to each host application's Vue 3 frontend.

Requires Node.js 22+, JDK 21, and PostgreSQL or SQLite.

## Create And Run

Set `APP_NAME`, `STUDIO_GIT_URL`, and the connection settings below. Create a PostgreSQL database with the same name as `APP_NAME` before running the application; the workspace directory and application module also use that name.

```shell
APP_NAME="demo"
STUDIO_GIT_URL="http://192.168.31.250:8000/zjarlin/code-studio.git"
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

`STUDIO_GIT_URL` is your Studio repository's clone URL. Replace the example with a GitLab, GitHub, or other Git remote, using HTTPS or SSH as needed. The CLI uses Git and your existing Git credentials; it has no default hosting address. New checkouts require `--studio-repo` or `CODE_STUDIO_STUDIO_REPOSITORY_URL`. Later commands use the existing `studio` checkout and its `origin`; npm package repository metadata does not select the clone source.

The backend exposes its business endpoints under the configured API prefix (default `/admin-api`), including `/admin-api/runtime-crud/**` for metadata-driven CRUD. The host Vue application owns navigation, pages, and static asset delivery.

Creating an application also creates its companion `lib/<name>-lib` module. In `source` mode, reusable libraries stay in the cloned `studio/lib` tree; the application selects capabilities through its dependencies and metadata. In `published` mode, artifacts are aligned by `site.addzero:platform-bom`. The initial default is `source`, and existing workspaces are never switched automatically.

## Metadata Resources

Metadata lives as native Avue options in `runtime_resource(code, definition)`: `code` names the resource and `definition` holds the Avue option object, including the business `table` (for example `code=simulator` with `table=iot_simulator`). The frontend renders tables and forms from those options at runtime, so business pages carry no handwritten table or form code. CRUD is executed by `lib/common/crud/runtime-crud` over JDBC and supports PostgreSQL and SQLite only. Nothing is compiled from metadata: there is no build-time metadata code generator, and builds do not connect to a metadata database.

## Dev And Prod

- Dev: provide `DB_JDBC_URL`, `DB_USERNAME`, and `DB_PASSWORD` through environment variables. There is no local settings file to edit.
- Prod: set `DB_JDBC_URL`, `DB_USERNAME`, and `DB_PASSWORD` in the deployment environment. Do not commit production credentials.

Generated applications no longer install a Studio metadata service: business pages are `runtime_resource` rows rendered by the application UI, and CRUD runs through `lib/common/crud/runtime-crud`.

## Commands

| Command | Purpose |
| --- | --- |
| `code-studio init [directory] --studio-repo <url> [--infra source\|published]` | Initialize or update the workspace integration. |
| `code-studio add app <name>` | Create an application using the persisted infrastructure mode. |
| `code-studio add library <name>` | Create a library without a main class. |
| `code-studio dev <module>` | Run an application module. Libraries have no standalone host; their pages are `runtime_resource` rows rendered by the application UI. |
| `code-studio generate pipeline <app>` | Backfill missing TeamCity pipeline scaffold files. |
| `code-studio doctor` | Validate workspace wiring and contributor resolution. |
| `code-studio upgrade` | Fast-forward Studio to the remote default branch and run its updated initializer. |

`refresh` / `sync` 已退役，调用即报错；元数据编辑在界面内完成。

`--platform-version yyyy.MM.dd` overrides the pinned compatibility version only in `published` mode.

## Upgrade And Run

Upgrades follow `studio`'s existing `origin`, so the repository URL does not need to be repeated. To move an existing checkout to another host, update its remote with `git -C studio remote set-url origin "$STUDIO_GIT_URL"` first. If `studio` is a Git submodule, also update its URL in `.gitmodules`. Moving the repository does not require publishing the CLI again.

```shell
APP_NAME="demo"
export DB_JDBC_URL="jdbc:postgresql://127.0.0.1:5432/$APP_NAME"
export DB_USERNAME="postgres"
export DB_PASSWORD="postgres"

# No changes needed below.
WORKSPACE_DIR="$HOME/Desktop/$APP_NAME"

cd "$WORKSPACE_DIR"
npx --yes code-studio@latest upgrade
npx --yes code-studio@latest doctor
./kotlin run -m "$APP_NAME"
```

The host Studio reads `DB_JDBC_URL`, `DB_USERNAME`, and `DB_PASSWORD` from the environment.

Each contributor manifest has one stable ID and an explicit dependency graph:

```json
{
  "formatVersion": 1,
  "id": "identity.users",
  "migrationLocation": "classpath:db/studio/metadata/identity.users",
  "requires": ["identity.foundation"]
}
```

The application datasource stores everything in one schema and one Flyway history table (`flyway_schema_history`). Runtime resources live in `runtime_resource(code, definition)`; the definition is an Avue option, so rendering and CRUD need no generated source. Both PostgreSQL (`jdbc:postgresql:`) and SQLite (`jdbc:sqlite:` with `SQLiteDialect`) are supported; a central multi-application catalog is not part of the runtime, and builds never connect to a metadata database.

### Experimental desktop target

`code-studio generate pipeline <app> --target desktop` creates an Electron host in
the consuming workspace's application module (legacy layouts use `apps/<app>/desktop`) and a separate `.teamcity-<app>-desktop` settings directory.
Existing Web pipelines and customized files are preserved. The native builds
bundle a Java runtime and target macOS DMG, Windows NSIS and Linux AppImage.
See the [desktop host contract](packages/common/cli/templates/desktop/README.md).

The default generated application includes SQLite business schemas, tenant and
role seeds, dictionaries, administrator/navigation initialization, runtime contracts
and cache migrations. The desktop overlay selects local object storage. A real
macOS arm64 package has passed captcha/password login, authenticated CRUD, attachment
round trips and restart persistence. Linux arm64 AppImage packaging and startup
have also passed with those JAR/Vue artifacts and a native Linux runtime. Windows
native packages, the full Linux source pipeline, remote CI and macOS
signing/notarization remain unverified.

This target currently requires source infrastructure. Desktop consumes the same
Kotlin sources and Flyway migrations as the server. Existing applications must supply
`src/main/resources/db/migration-sqlite` before generation, and optional modules need
their own compatibility audit. Migrations are hand-written versioned files: the former
metadata-to-SQLite DDL generators were removed together with the metadata code
generator, so a schema change is a reviewed migration, not a regenerated candidate.
General table-rebuild upgrades are not automated. Builds are paused initially and
perform startup smoke checks.

## Submodule Contract

The consuming workspace registers only reusable modules; Studio itself has no `apps/` directory:

```yaml
modules:
  - ./studio/lib/*/*
  # lib/biz/iot 既是模块又是协议/驱动的容器，需要额外一层通配
  - ./studio/lib/biz/iot/*
```

Application and library modules are plain Amper modules: they declare their own `module.yaml` dependencies,
apply `//studio/build-config/common-jvm.module-template.yaml` when they are JVM libraries, and opt into
`dependency-injection.module-template.yaml` when they expose Koin components.

Studio no longer ships a metadata database, code generator or source-generation build plugin. Runtime CRUD
for existing tables is provided by `lib/common/crud/runtime-crud` (trusted backend registers Avue options;
browser pages come from `packages/common/runtime-crud`) and supports PostgreSQL and SQLite only.

## Repository Development

Requirements are JDK 21, Node.js 22 or newer, and pnpm 10.

```shell
pnpm install --frozen-lockfile
npm --prefix packages/common/cli ci
./kotlin check
pnpm run test:openapi-workbench
pnpm run typecheck
npm --prefix packages/common/cli test
```

CI runs Kotlin, TypeScript utility, and CLI checks both as a standalone checkout and as a `studio/` submodule in a minimal host. Tagged `v*` releases publish the `code-studio` npm package with provenance.

An npm trusted publisher can only be configured after the package exists. Bootstrap `v0.1.0` with an `NPM_TOKEN` repository secret, then register `zjarlin/code-studio` and `.github/workflows/release.yml` as the package's GitHub trusted publisher and delete the secret. Later tags use OIDC without a long-lived publish token.

## Layout

- `lib/{biz,system,common}`: reusable backend libraries, split into business, system, and common buckets.
- `packages/{biz,system,common}`: reusable frontend packages, split into business, system, and common buckets.
- `lib/common/metadata/metadata-core`: JVM/Wasm shared API contracts and pure LSI metadata.
- `lib/common/lsi` and feature directories: runtime LSI contracts (route/contract snapshots, validation rules) and the embedded server. There is no separate development-host module: interfaces are read at runtime from `/v3/api-docs` and imported into the page/interface library, then bound on the canvas.
- `lib/common/crud/runtime-crud` + `packages/common/runtime-crud`: runtime metadata CRUD. A UI page is one
  `runtime_resource(code, definition)` row whose `definition` is a native Avue `option`; the backend runs
  parameterized JDBC against an existing table. PostgreSQL and SQLite only.
- `build-tools`: **removed on 2026-11-13** together with the whole code-generation chain
  (`source-generation`, `dto-analysis`, `web-ui`). Do not reintroduce compiler plugins here.
- `packages/common/cli`: public `code-studio` npm package.
- `packages/common/openapi-workbench`: framework-neutral OpenAPI inspection and TypeScript generation utilities.
- `packages/common/permission-meta`: Vue 3 build-time `v-meta` collector that emits a tree-shaped permission metadata file and injects stable ids into the runtime `v-permission-meta` directive.
