# code-studio CLI

The npm package is a repository launcher. It clones your selected Git remote's default
branch and invokes `studio/packages/cli/bin/code-studio.js`. It does not contain
the scaffolding implementation, templates, module paths, or frontend assets.
Those stay in the repository and change together with Studio. Updating the
React UI does not require publishing the launcher again.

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
