import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { moduleScaffolds, renderApplication, renderGitignore } from "../src/workspace.js";

const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const WORKSPACE_ROOT = path.resolve("/example-workspace");

function application(mode = "source", segments = ["example"]) {
  return moduleScaffolds(WORKSPACE_ROOT, "app", segments, { mode, platformVersion: "2026.08.28" })[0];
}

function content(scaffold, relativePath) {
  const value = scaffold.files.get(path.join(scaffold.directory, relativePath));
  assert.equal(typeof value, "string", `missing ${relativePath}`);
  return value;
}

test("source applications use existing database authentication and starter modules", () => {
  const app = application();
  const manifest = parse(content(app, "module.yaml"));
  assert.equal(manifest.product, "jvm/app");
  assert.deepEqual(manifest.apply, [
    "//studio/build-config/code-studio.module-template.yaml",
    "//studio/build-config/http-server.module-template.yaml",
    "//studio/build-config/persistence.module-template.yaml",
  ]);
  for (const dependency of [
    "//lib/example-lib",
    "//studio/lib/system/user",
    "//studio/lib/system/message",
    "//studio/lib/common/security/impl-security-ktor",
    "//studio/lib/common/database/impl-database-ktor",
    "//studio/lib/common/cache/impl-cache-ktor",
    "//studio/lib/common/web/impl-web-ktor",
    "//studio/lib/common/business-controller/impl-business-controller-ktor",
    "//studio/lib/common/studio/impl-studio-ktor",
  ]) {
    assert.ok(manifest.dependencies.includes(dependency), dependency);
  }
  for (const dependency of manifest.dependencies.filter((value) => value.startsWith("//studio/"))) {
    const module = path.join(REPOSITORY_ROOT, dependency.slice("//studio/".length), "module.yaml");
    assert.ok(existsSync(module), `missing source runtime module ${dependency}`);
  }
  assert.ok(!manifest.dependencies.some((value) => value.includes("impl-development-host")));
  const plugin = manifest.settings.kotlin.compilerPlugins.find((item) => item.id === "io.insert-koin.compiler.plugin");
  assert.equal(plugin.dependency, "$libs.koin.compiler.plugin");
  assert.equal(plugin.options.compileSafety, "true");
  assert.equal(plugin.options.unsafeDslChecks, "true");
  const contributor = JSON.parse(content(app, "src/main/resources/META-INF/code-studio/contributor.json"));
  assert.ok(contributor.requires.includes("system-user"));
  assert.ok(contributor.requires.includes("system-message"));
  assert.ok(contributor.requires.includes("example-lib"));
});

test("published applications resolve the same runtime from published artifacts", () => {
  const app = application("published");
  const manifest = parse(content(app, "module.yaml"));
  for (const dependency of [
    "$libs.addzero.system.user",
    "$libs.addzero.system.message",
    "$libs.addzero.starter.security",
    "$libs.addzero.starter.database",
    "$libs.addzero.starter.cache",
    "$libs.addzero.starter.web",
    "$libs.addzero.starter.studio",
  ]) {
    assert.ok(manifest.dependencies.includes(dependency), dependency);
  }
  assert.ok(!manifest.dependencies.some((value) => typeof value === "string" && value.startsWith("//studio/lib/")));
  assert.ok(manifest.plugins["source-generation"].contributorClasspath.includes("site.addzero:system-user:2026.08.28"));
  assert.equal(content(app, "src/main/kotlin/application/example/Application.kt"), renderApplication("application.example"));
});

test("generated runtime configuration requires external secrets and enables the real login boundary", () => {
  const app = application();
  const main = parse(content(app, "src/main/resources/application.yaml"));
  const common = parse(content(app, "src/main/resources/config/common.yaml"));
  const development = parse(content(app, "src/main/resources/config/dev/application.yaml"));
  const production = parse(content(app, "src/main/resources/config/prod/application.yaml"));
  assert.deepEqual(main.ktor.application.modules, ["application.example.ApplicationKt.module"]);
  assert.equal(main.ktor.deployment.port, "$PORT:48080");
  assert.equal(common.app.identity.mode, "LOCAL");
  assert.equal(common.app.authentication.provider, "database");
  assert.equal(common.app.web.apiPrefix, "$API_PREFIX:/admin-api");
  assert.equal(common.app.database.jdbcUrl, "$DB_JDBC_URL");
  assert.equal(common.app.database.username, "$DB_USERNAME");
  assert.equal(common.app.database.password, "$DB_PASSWORD");
  assert.equal(common.app.jwt.secret, "$JWT_SECRET");
  assert.equal(common.app.database.migrationsEnabled, true);
  assert.equal(common.app.database.migrationValidateOnMigrate, true);
  assert.equal(common.app.database.migrationOutOfOrder, false);
  // 安全开关按环境分流：开发默认关闭，生产默认开启（与平台宿主一致）。
  assert.deepEqual(development.app.security, {
    tokenValidation: "$TOKEN_VALIDATION:false",
    restPermissionValidation: "$REST_PERMISSION_VALIDATION:false",
  });
  assert.deepEqual(production.app.security, {
    tokenValidation: "$TOKEN_VALIDATION:true",
    restPermissionValidation: "$REST_PERMISSION_VALIDATION:true",
  });
  assert.equal(common.app.captcha.enabled, "$CAPTCHA_ENABLED:true");
  assert.equal(common.app.captcha.type, "$CAPTCHA_TYPE:blockPuzzle");
  assert.equal(common.app.captcha.waterMark, "$CAPTCHA_WATER_MARK:example");
  assert.deepEqual(common.app.admin, { userId: 1, tenantId: 1, passwordHash: "$ADMIN_PASSWORD_HASH" });
  assert.equal(common.app.objectStorage.type, "pg");
  assert.equal(development.app.profile.active, "dev");
  assert.equal(development.app.studio.enabled, "$STUDIO_ENABLED:true");
  assert.equal(production.app.profile.active, "prod");
  assert.equal(production.app.studio.enabled, "$STUDIO_ENABLED:true");
  assert.equal(production.app.studio.loginOnly, "$STUDIO_LOGIN_ONLY:true");
  assert.ok(!renderGitignore("").includes("admin.json"));
});

test("runtime template follows the canonical Koin host and renders stable nested package names", () => {
  const app = application("source", ["operations", "my-app"]);
  const source = content(app, "src/main/kotlin/application/operations/my_app/Application.kt");
  assert.match(source, /^package application\.operations\.my_app\n/);
  const compiler = readFileSync(path.join(REPOSITORY_ROOT, "lib/common/compiler/application/src/main/kotlin/site/addzero/application/compiler/ApplicationCompiler.kt"), "utf8");
  for (const statement of [
    "EngineMain.main(configArguments + args)",
    "properties(mapOf(APPLICATION_CONFIG_PROPERTY to config))",
    "withConfiguration<ApplicationGraph>()",
    "installStarters(getKoin().getAll<AppStarter>())",
    "@KoinApplication(modules = [ApplicationHostModule::class])",
  ]) {
    assert.ok(source.includes(statement), statement);
    assert.ok(compiler.includes(statement), `canonical compiler lacks ${statement}`);
  }
  assert.match(source, /@ComponentScan\("site\.addzero", "application"\)/);
  assert.match(source, /-config=config\/\$profile\/application\.yaml/);
  assert.doesNotMatch(source, /runApplicationDevelopmentHost|UserAuthenticator|BCrypt|route\(/);
  assert.doesNotMatch(source, /\{\{[A-Z_]+\}\}/);
  assert.deepEqual([...application("source", ["operations", "my-app"]).files], [...app.files]);
});
