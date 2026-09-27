# Desktop host (experimental)

This host reuses the application's Vue output and JVM executable JAR. A native
JDK is reduced with jlink and bundled with Electron; end users do not need Java.
The renderer has a stable app://desktop origin, serves SPA routes from packaged
resources and forwards its configured API prefix to a loopback backend. Node
integration is disabled. The main process owns the backend and a single-instance
lock; SQLite and the persistent JWT secret live in Electron's userData directory.
The backend binds port zero on 127.0.0.1. After Ktor binds the socket, it atomically
writes its actual port, PID and launch identifier into a private per-launch directory.
The host validates that handshake before checking health; it never releases and
reclaims a guessed free port. Older customized shells must update runtime.cjs and
the source impl-application-ktor together to adopt this handshake.

## Required application compatibility

SQLite driver support does not make PostgreSQL-specific features portable. Before
enabling this pipeline, supply SQLite migrations for every selected feature under
db/migration-sqlite. desktop.yaml selects the local object-storage provider, and
the generator adds its source dependency to existing hosts without replacing
their other module configuration. Files live under userData/objects. The default
PostgreSQL metadata migrations are not compatible. Studio authoring remains PostgreSQL-based; compile from committed
metadata snapshots. Do not disable migrations or authentication to pass smoke tests.
The SQLite in-process task lock only applies to this single desktop instance.

Runtime contract snapshots are generated for both PostgreSQL and SQLite from the
same metadata. The default generated application includes 28 system business and
junction tables, tenant/role and dictionary seeds, application administrator/menu
initialization, runtime contracts and cache migrations. Both database initializers
use the same administrator password hash. Optional modules (including IoT) require
separate SQLite compatibility work.

Existing applications must first supply versioned application migrations under
src/main/resources/db/migration-sqlite; pipeline generation rejects a missing or
empty directory before changing files. It does not convert PostgreSQL migrations,
copy production data or reset credentials. The directory check is only a prerequisite,
not proof that every selected feature is compatible.

For a new feature, generate a candidate baseline from its versioned metadata with
./kotlin do generateCodeStudioSqliteBaseline -m <module>, review the candidate under
build/tasks/_<module>_generateCodeStudioSqliteBaseline@source-generation/candidate,
then add it as a new immutable Flyway migration. Never rewrite an applied baseline.
The SQLite DDL renderer supports initial schemas and guarded additive changes;
unsupported changes fail explicitly and require a reviewed manual migration. General
table-rebuild upgrades and the PostgreSQL Studio authoring control plane are not ported.

For an existing database, configure the module's
`plugins.source-generation.sqliteSchemaSnapshot` with an independent SQLite backup,
then run `./kotlin do generateCodeStudioSqliteMigration -m <module>`. The snapshot is
an explicit build input, opened read-only with immutable semantics. The task reads
compiled metadata without PostgreSQL, compares actual columns and primary keys, and
generates only new tables or safe added columns. It rejects incompatible existing
columns and does not execute the candidate. Use a new versioned migration after review.

The startup check accepts both a raw health status and Studio's successful
CommonResult envelope. It proves process readiness, not login or business CRUD.

The desktop target currently requires source infrastructure. The new local
provider has not been published in the platform artifacts yet; generation rejects
published mode before changing host files instead of mixing source and Maven dependencies.

ui/app.config.json must use a relative API prefix (for example /admin-api). HTTP
requests are proxied; WebSocket applications need a separate transport adapter.
desktop.yaml is loaded after the host's prod configuration. Existing hosts must
forward CLI arguments to EngineMain and consume database migrationLocations.

## Build

Run node apps/<app>/desktop/build.cjs at the workspace root. Requires Node 22.13+,
npm on PATH, a native JDK 21+ in JAVA_HOME, and the normal host build prerequisites.
The build checks the JVM specification version and CPU architecture before compiling
or staging resources; a JDK 17 or a JDK for a different Node architecture fails early.
For nested modules, use their actual path, such as
`node apps/sales/orders/desktop/build.cjs`. The generated pipeline preserves that
path and the script locates the owning `project.yaml` from its application directory.
Run each target on its matching OS and CPU architecture. Linux agents need a
display (for example Xvfb); Windows agents need an interactive desktop session.
Linux agents also need Electron's system libraries and working unprivileged user
namespaces or a correctly installed sandbox helper. Do not disable the renderer
sandbox. The current arm64 AppImage runtime requires `libz.so` (provided by
`zlib1g-dev` on Ubuntu 22.04). Linux builds additionally smoke-test the AppImage
with `--appimage-extract-and-run`, which does not require a FUSE mount.

The separate .teamcity-<app>-desktop/settings.kts defines paused macOS, Windows
and Linux builds. Configure a TeamCity project to use that settings directory,
then enable builds after the application's SQLite migration and launch checks
pass. Regeneration preserves all existing files, including custom pipelines.

Commit package-lock.json and change version in both npm manifests for a release.
Builds perform npm ci, package the JAR, build Vue, stage a native JRE, launch against
a fresh SQLite file, produce the native installer and smoke-test the packaged
executable. Artifacts are in dist; build-info.json records version, revision and
architecture. A failing smoke test retains backend.log in a printed temp folder.

Supply electron-builder signing/notarization secrets through protected TeamCity
parameters or the agent environment (CSC_LINK/CSC_KEY_PASSWORD and the supported
Apple notarization credentials). No empty credentials override inherited values.
Without signing credentials packages are for local testing, not verified public
distribution. No artifact is published automatically.

`DESKTOP_BUILD_MODE` defaults to `development`. Set it to `release` in the generated
TeamCity build parameters for distribution. macOS release builds require a signing
identity and a complete notarization credential set: `APPLE_ID`,
`APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`; or `APPLE_API_KEY`,
`APPLE_API_KEY_ID`, `APPLE_API_ISSUER`; or `APPLE_KEYCHAIN_PROFILE` (optionally
`APPLE_KEYCHAIN`). Release builds enforce signing and notarization, then check the
app with codesign, stapler and Gatekeeper. Windows releases enforce signing and
verify Authenticode on both the executable and NSIS installer. Linux produces an
unsigned AppImage; no universal signing scheme is configured. Release mode on
macOS submits the application to Apple's notarization service.

Every successful build writes installer `SHA256SUMS` and records its build mode
in `build-info.json`. The generated pipeline collects installers and these two
files, excluding the unpacked application directory. Existing customized hosts
must adopt both `build.cjs` and `release.cjs` to enable these checks. Signing and
notarization checks still require validation on agents with real credentials.

## Verification scope

A real generated application has been built and exercised as an unsigned macOS
arm64 DMG: captcha/password login, permission menus, authenticated configuration
CRUD, local attachment upload/download and persistence across backend restarts.
The packaged Electron renderer has also passed login and menu rendering. Native
Windows builds, upgrade from a previously released application, signing and
notarization remain separate release checks.
Linux arm64 packaging has passed in an isolated Ubuntu 22.04 environment using
the same real JAR and Vue output with a native Linux JRE and Electron. Both the
unpacked executable and AppImage extraction-and-run passed renderer/SQLite startup
checks with the sandbox enabled. This does not verify a full Linux source build,
FUSE mounting, desktop integration or a remote TeamCity agent.
Two locally built application versions have passed an additive SQLite migration:
historical checksums, existing credentials, JWT, business records and attachments
were preserved across upgrade and another restart. Persistence tests also verify
that a failing migration rolls back earlier DDL in the same migration transaction.

From the workspace root, validate real packaged backend resources with:

```sh
node studio/packages/cli/scripts/verify-generated-backend.mjs \
  --resources /path/to/Application.app/Contents/Resources \
  --credentials /private/path/administrator.json
```

The private JSON contains username and password for that generated application's
initializer. The verifier creates its own isolated SQLite directory, checks actual
captcha and password authentication, CRUD, attachments and restart persistence, and
always stops its backend. Credentials and tokens are not printed. Node 22.13+ is
required for its node:sqlite test tooling. Retained test data includes backend.log.

To verify a versioned application upgrade, additionally pass
`--upgrade-resources <new-version-resources> --upgrade-version <flyway-version>`.
The original application creates authenticated business records and an attachment;
the new application starts against the same file database. The verifier checks the
new migration, unchanged historical checksums, existing password login and JWT,
records and attachment bytes, then restarts again to check migration idempotency.
Use resources built from two real application versions. The migration must be
absent from the first version; do not edit old migration files to simulate an upgrade.
