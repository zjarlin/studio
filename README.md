# Code Studio

Code Studio is an application-owned metadata compiler and backend development runtime for Amper projects. It provides generated CRUD, convention files, routes, and OpenAPI metadata without introducing a central Studio process or database. User-facing pages belong to each host application's Vue 3 frontend.

Requires Node.js 22+, JDK 21, and PostgreSQL.

## Create And Run

Set `APP_NAME`, `STUDIO_GIT_URL`, and the connection settings below. Create a PostgreSQL database with the same name as `APP_NAME` before running the application; the workspace directory and application module also use that name.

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

`STUDIO_GIT_URL` is your Studio repository's clone URL. Replace the example with a GitLab, GitHub, or other Git remote, using HTTPS or SSH as needed. The CLI uses Git and your existing Git credentials; it has no default hosting address. New checkouts require `--studio-repo` or `CODE_STUDIO_STUDIO_REPOSITORY_URL`. Later commands use the existing `studio` checkout and its `origin`; npm package repository metadata does not select the clone source.

The backend exposes Studio metadata endpoints at `/studio/config` and `/studio/api/*`, plus reusable management endpoints under `/console/api/`. The host Vue application owns navigation, pages, and static asset delivery.

Creating an application also creates its companion `lib/<name>-lib` module. In `source` mode, reusable libraries stay in the cloned `studio/lib` tree; the application selects capabilities through its dependencies and metadata. In `published` mode, artifacts are aligned by `site.addzero:platform-bom`. The initial default is `source`, and existing workspaces are never switched automatically.

## Metadata Resources

The Studio library workspace stores models, DTOs, dictionaries, constants, contracts, and composable Groovy functions. Dictionary items can optionally generate typed Kotlin enums. A function declares its parameters and dependencies; the compiler emits a runtime catalog, and generated HTTP operations can execute the stored function without a handwritten Service implementation. Application configuration selects database and object-storage providers such as PostgreSQL and MinIO, then persists environment-aware configuration entries for generated host files.

System modules read PostgreSQL metadata through JDBC on every build. CRUD, DTO, route, enum, function, and documentation sources are generated from those records; authentication, storage adapters, and other integration-specific algorithms remain editable code where they need runtime services.

## Dev And Prod

- Dev: edit `.code-studio/local.yaml`. `DB_JDBC_URL`, `DB_USERNAME`, `DB_PASSWORD`, and `CODE_STUDIO_PORT` environment variables override it.
- Prod: set `DB_JDBC_URL`, `DB_USERNAME`, `DB_PASSWORD`, and `CODE_STUDIO_PORT` in the deployment environment. Do not commit production credentials.

There is no separate dev/prod profile yet. Generated applications currently run the development host.

## Commands

| Command | Purpose |
| --- | --- |
| `code-studio init [directory] --studio-repo <url> [--infra source\|published]` | Initialize or update the workspace integration. |
| `code-studio add app <name>` | Create an application using the persisted infrastructure mode. |
| `code-studio add library <name>` | Create a library without a main class. |
| `code-studio dev <module>` | Run the shared development host. |
| `code-studio refresh <module>` | Explicitly install contributor metadata migrations; no file export. |
| `code-studio sync <module>` | Materialize editable generated sources. |
| `code-studio generate pipeline <app>` | Backfill missing TeamCity pipeline scaffold files. |
| `code-studio doctor` | Validate workspace wiring and contributor resolution. |
| `code-studio upgrade` | Fast-forward Studio to the remote default branch and run its updated initializer. |

`--platform-version yyyy.MM.dd` overrides the pinned compatibility version only in `published` mode.

## Upgrade And Run

Upgrades follow `studio`'s existing `origin`, so the repository URL does not need to be repeated. To move an existing checkout to another host, update its remote with `git -C studio remote set-url origin "$STUDIO_GIT_URL"` first. If `studio` is a Git submodule, also update its URL in `.gitmodules`. Moving the repository does not require publishing the CLI again.

```shell
APP_NAME="demo"
export CODE_STUDIO_PORT="8080"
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

The development host reads `.code-studio/local.yaml`; its values can reference `DB_JDBC_URL`, `DB_USERNAME`, and `DB_PASSWORD`. Each contributor uses an isolated `code_studio_dev_<normalized_contributor_id>` schema.

Each contributor manifest has one stable ID and an explicit dependency graph:

```json
{
  "formatVersion": 1,
  "id": "identity.users",
  "migrationLocation": "classpath:db/studio/metadata/identity.users",
  "requires": ["identity.foundation"]
}
```

The application datasource contains the `code_studio` control schema. Core migrations use `code_studio_core_history`, contributor migrations use `code_studio_metadata_history`, and business migrations retain `flyway_schema_history`. The persistence layer can run on SQLite (`jdbc:sqlite:` with `SQLiteDialect`), but the Studio control plane and its metadata migrations still require PostgreSQL; a central multi-application catalog is not part of the runtime.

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

This target currently requires source infrastructure. Studio authoring remains
PostgreSQL-based; desktop consumes generated Kotlin, SQLite migrations and runtime dictionaries. Existing applications
must supply SQLite initialization migrations before generation, and optional modules
need their own compatibility audit. SQLite DDL generation supports initial schemas
and guarded additive changes. `generateCodeStudioSqliteMigration` compares current PostgreSQL
metadata against an explicit, read-only SQLite file snapshot and emits incremental
candidates using PostgreSQL metadata. General table-rebuild upgrades and the online Studio
control plane are not ported. Builds are paused initially and perform startup smoke checks.

## Submodule Contract

The consuming workspace registers only reusable modules and build tools; Studio itself has no `apps/` directory:

```yaml
modules:
  - ./studio/build-tools/*
  - ./studio/lib/*/*
  # lib/biz/iot 既是模块又是协议/驱动的容器，需要额外一层通配
  - ./studio/lib/biz/iot/*

plugins:
  - ./studio/build-tools/source-generation
  - ./studio/build-tools/dto-analysis
```

Application and library modules opt in through one template:

```yaml
apply:
  - //studio/build-config/code-studio.module-template.yaml
```

Ordinary compilation, packaging and `sync` read PostgreSQL directly in read-only JDBC transactions. No metadata file snapshot is read, exported or packaged. Configure `METADATA_DB_JDBC_URL/USERNAME/PASSWORD/SCHEMA` for build and CI; desktop runtime can independently use SQLite. Only explicit `code-studio refresh` installs metadata migrations. Editable Controllers, Service implementations and convention files are materialized by `code-studio sync`. See [source-generation](build-tools/source-generation/README.md) for caching, configuration and validation boundaries.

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
- `tools/client-contract`: emits the OpenAPI contract consumed by host Vue applications.
- `lib/common/metadata/metadata-core`: JVM/Wasm shared API contracts and pure LSI metadata.
- `lib/common/compiler` and feature directories: LSI compilers, runtime contracts, embedded server, and reusable development host.
- `build-tools`: incremental Amper plugins.
- `tools/dev-host`: thin standalone launcher for the reusable library development host.
- `packages/common/cli`: public `code-studio` npm package.
- `packages/common/openapi-workbench`: framework-neutral OpenAPI inspection and TypeScript generation utilities.
- `packages/common/permission-meta`: Vue 3 build-time `v-meta` collector that emits a tree-shaped permission metadata file and injects stable ids into the runtime `v-permission-meta` directive.
