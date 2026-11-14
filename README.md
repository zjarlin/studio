# Code Studio

Code Studio is a reusable backend and frontend library set for Amper projects: runtime CRUD driven by Avue metadata, convention files, routes, and OpenAPI metadata, without a central Studio process or database. User-facing pages belong to each host application's Vue 3 frontend.

Requires Node.js 22+, JDK 21, and PostgreSQL or SQLite.

## Consume As A Submodule

There is no scaffolding CLI and no project generator: a host repository adds Studio as a `studio/` submodule and registers its own Amper modules. Nothing is generated from metadata, so there is no `init`/`add app`/`generate` step to run.

```shell
git submodule add http://192.168.31.250:8000/zjarlin/code-studio.git studio
```

The host then:

- lists the Studio modules it wants in its `project.yaml` (see [Submodule Contract](#submodule-contract)),
- declares a JVM application module whose `module.yaml` applies `//studio/build-config/http-server.module-template.yaml` and `//studio/build-config/persistence.module-template.yaml`,
- reads `DB_JDBC_URL`, `DB_USERNAME`, and `DB_PASSWORD` from the environment (no local settings file),
- runs the application with `./studio/kotlin run -m <module>`.

The backend exposes its business endpoints under the configured API prefix (default `/admin-api`), including `/admin-api/runtime-crud/**` for metadata-driven CRUD. The host Vue application owns navigation, pages, and static asset delivery.

## Metadata Resources

Metadata lives as native Avue options in `runtime_resource(code, definition)`: `code` names the resource and `definition` holds the Avue option object, including the business `table` (for example `code=simulator` with `table=iot_simulator`). The frontend renders tables and forms from those options at runtime, so business pages carry no handwritten table or form code. CRUD is executed by `lib/common/crud/runtime-crud` over JDBC and supports PostgreSQL and SQLite only. Nothing is compiled from metadata: there is no build-time metadata code generator, and builds do not connect to a metadata database.

## Dev And Prod

- Dev: provide `DB_JDBC_URL`, `DB_USERNAME`, and `DB_PASSWORD` through environment variables. There is no local settings file to edit.
- Prod: set `DB_JDBC_URL`, `DB_USERNAME`, and `DB_PASSWORD` in the deployment environment. Do not commit production credentials.

Hosts do not run a Studio metadata service: business pages are `runtime_resource` rows rendered by the application UI, and CRUD runs through `lib/common/crud/runtime-crud`.

## Upgrade

Upgrades are ordinary submodule moves; there is no CLI to fast-forward or re-initialize.

```shell
git -C studio fetch origin
git -C studio checkout origin/main
git add studio && git commit -m "chore: bump studio"
```

Push the Studio commit first, then the host's gitlink (`studio/scripts/verify-submodule-pin.sh` enforces this). Moving the repository to another host is `git -C studio remote set-url origin <url>` plus the `.gitmodules` update.

A host's datasource stores everything in one schema and one Flyway history table (`flyway_schema_history`). Runtime resources live in `runtime_resource(code, definition)`; the definition is an Avue option, so rendering and CRUD need no generated source. Both PostgreSQL (`jdbc:postgresql:`) and SQLite (`jdbc:sqlite:` with `SQLiteDialect`) are supported; a central multi-application catalog is not part of the runtime, and builds never connect to a metadata database.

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
./kotlin check
pnpm run test:openapi-workbench
pnpm run typecheck
```

CI runs Kotlin checks and TypeScript utility checks both as a standalone checkout and as a `studio/` submodule in a minimal host. `packages/*` deploy as source through the host's Vite/tsconfig paths; there is no npm publish pipeline.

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
- `packages/common/cli`: **removed on 2026-11-14** together with the workspace scaffolding CLI
  (`init` / `add app` / `generate pipeline`), its admin-shell and desktop host templates, and the npm publish workflow.
- `packages/common/openapi-workbench`: framework-neutral OpenAPI inspection and TypeScript generation utilities.
- `packages/common/permission-meta`: Vue 3 build-time `v-meta` collector that emits a tree-shaped permission metadata file and injects stable ids into the runtime `v-permission-meta` directive.
