import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { main } from "../src/cli.js";
import { resolveFrontendConfig } from "../src/frontend.js";
import { APPLICATION_NAVIGATION_FILE, applicationNavigationFiles } from "../src/navigation.js";
import { createDefaultMenus } from "../templates/admin-shell/src/features/navigation/catalog.mjs";

const SOURCE_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

function workspace(t) {
  const root = mkdtempSync(path.join(tmpdir(), "admin-scaffold-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function run(root, ...args) {
  const output = [];
  // 页面生成测试跳过源码克隆，使用发布模式声明宿主依赖的外部贡献者。
  const command = args[0] === "init" && !args.includes("--infra")
    ? [...args, "--infra", "published"]
    : args;
  return main(command, { cwd: root, env: { CODE_STUDIO_LAYOUT: "legacy" }, output: (line) => output.push(line) }).then(() => output.join("\n"));
}

function readConfig(root, app = "example") {
  return JSON.parse(readFileSync(path.join(root, "apps", app, "ui", "app.config.json"), "utf8"));
}

test("application navigation migration derives only home and examples from the shared catalog", () => {
  const first = applicationNavigationFiles("/example/app");
  assert.deepEqual(applicationNavigationFiles("/example/app"), first);
  const sql = first.get(path.join("/example/app", APPLICATION_NAVIGATION_FILE));
  assert.ok(sql);
  const menus = createDefaultMenus();
  const examples = menus.find((menu) => menu.path === "/examples");
  const selected = menus.filter((menu) => menu.path === "/home" || menu.id === examples.id || menu.parentId === examples.id);
  assert.equal(selected.length, 4);
  for (const menu of selected) {
    assert.equal(Number.isSafeInteger(9000000000000 + menu.id), true);
    assert.ok(sql.includes(`(${9000000000000 + menu.id}, `));
    for (const value of [menu.name, menu.path, menu.icon, menu.component]) {
      assert.ok(sql.includes(`'${value.replaceAll("'", "''")}'`), value);
    }
  }
  for (const menu of menus.filter((menu) => !selected.includes(menu))) {
    assert.equal(sql.includes(`(${9000000000000 + menu.id}, `), false);
  }
  assert.match(sql, /COALESCE\("parent_id", 0\) = 0/);
  assert.match(sql, /BTRIM\("path", '\/'\) = seed.parent_path/);
  assert.match(sql, /COALESCE\("parent_id", 0\) = target_parent/);
  assert.match(sql, /"path" = seed.path OR "path" = seed.full_path/);
  assert.match(sql, /应用菜单预留编号 % 已被其他路由占用/);
  assert.match(sql, /CURRENT_TIMESTAMP, CURRENT_TIMESTAMP/);
  assert.doesNotMatch(sql, /\bUPDATE\b|\bDELETE\b|\bTRUNCATE\b|ON CONFLICT|role_menu_mapping/);
});

test("init --app generates a configurable Yudao host and both example pages", async (t) => {
  const root = workspace(t);
  const title = '示例 "应用" <管理> \\ 名称';
  await run(root, "init", "--skip-studio", "--app", "example", "--app-title", title,
    "--theme-color", "#1677ff", "--ui-base", "/console/", "--api-base", "https://example.invalid/admin-api");
  const config = readConfig(root);
  assert.equal(config.title, title);
  assert.equal(config.themeColor, "#1677ff");
  assert.equal(config.basePath, "/console/");
  assert.equal(config.apiBase, "https://example.invalid/admin-api");
  assert.equal(config.appId, "example");
  assert.equal(config.dataMode, "api");
  const navigation = path.join(root, "apps/example", APPLICATION_NAVIGATION_FILE);
  assert.equal(readFileSync(navigation, "utf8"), applicationNavigationFiles(path.join(root, "apps/example")).get(navigation));
  for (const file of ["package.json", "src/pages/examples/crud.vue", "src/pages/examples/tree-table.vue", "public/logo.svg", "src/pages/login.vue", "src/pages/user/profile.vue", "src/features/navigation/catalog.mjs", "LICENSE"]) {
    assert.ok(existsSync(path.join(root, "apps/example/ui", file)), file);
  }
  assert.ok(existsSync(path.join(root, "lib/example-lib/module.yaml")));
  assert.equal(existsSync(path.join(root, ".run/Code Studio - Create Application.run.xml")), false);
});

test("workspace defaults are inherited, add app overrides stay local, and none opts out", async (t) => {
  const root = workspace(t);
  await run(root, "init", "--skip-studio", "--theme-color", "#123456");
  await run(root, "add", "app", "first", "--app-title", "首个应用");
  await run(root, "add", "app", "second");
  await run(root, "add", "app", "backend", "--frontend", "none");
  assert.equal(readConfig(root, "first").title, "首个应用");
  assert.equal(readConfig(root, "second").title, "second");
  assert.equal(readConfig(root, "second").themeColor, "#123456");
  assert.equal(existsSync(path.join(root, "apps/backend/ui")), false);
  assert.equal(existsSync(path.join(root, "apps/backend", APPLICATION_NAVIGATION_FILE)), false);
});

test("init and add app dry runs enumerate frontend output without mutation", async (t) => {
  const root = workspace(t);
  const preview = await run(root, "init", "--skip-studio", "--dry-run", "--app", "example");
  assert.match(preview, /would write .*ui.*app.config.json/);
  assert.match(preview, /would write .*tree-table.vue/);
  assert.match(preview, /would write .*V20260920_020000__initialize_application_navigation\.sql/);
  assert.deepEqual(readdirSync(root), []);
  await run(root, "init", "--skip-studio");
  await run(root, "add", "app", "example", "--dry-run");
  assert.equal(existsSync(path.join(root, "apps")), false);
});

test("logo files are copied into workspace defaults and each generated host", async (t) => {
  const root = workspace(t);
  const imageDirectory = workspace(t);
  const image = path.join(imageDirectory, "brand.png");
  const content = Buffer.from([137, 80, 78, 71, 0, 255, 1, 2]);
  writeFileSync(image, content);
  await run(root, "init", "--skip-studio", "--app", "example", "--app-logo", image);
  rmSync(image);
  await run(root, "add", "app", "second");
  assert.equal(readConfig(root).logo, "/app-logo.png");
  assert.deepEqual(readFileSync(path.join(root, "apps/second/ui/public/app-logo.png")), content);
});

test("reinitialization preserves customized application files and duplicate app fails before writes", async (t) => {
  const root = workspace(t);
  await run(root, "init", "--skip-studio", "--app", "example");
  const file = path.join(root, "apps/example/ui/src/pages/examples/crud.vue");
  writeFileSync(file, "<template>用户的修改</template>\n");
  await run(root, "init", "--yes", "--skip-studio");
  assert.equal(readFileSync(file, "utf8"), "<template>用户的修改</template>\n");
  const before = readFileSync(path.join(root, ".code-studio/frontend.json"), "utf8");
  await assert.rejects(run(root, "init", "--yes", "--skip-studio", "--app", "example", "--app-title", "覆盖"), /already exists|not empty/);
  assert.equal(readFileSync(path.join(root, ".code-studio/frontend.json"), "utf8"), before);
});

test("invalid configuration and option placement fail before writing", async (t) => {
  const root = workspace(t);
  for (const args of [
    ["init", "--skip-studio", "--frontend", "unknown"],
    ["init", "--skip-studio", "--theme-color", "red"],
    ["init", "--skip-studio", "--ui-base", "//evil.invalid"],
    ["init", "--skip-studio", "--api-base", "javascript:alert(1)"],
    ["init", "--skip-studio", "--app-logo", "./missing.png"],
    ["init", "--skip-studio", "--app-title", ""],
    ["add", "library", "sample", "--frontend", "yudao"],
    ["doctor", "--app", "example"],
  ]) {
    await assert.rejects(run(root, ...args));
    assert.deepEqual(readdirSync(root), []);
  }
});

test("nonempty host directories and malformed stored defaults are protected", async (t) => {
  const root = workspace(t);
  await run(root, "init", "--skip-studio");
  const directory = path.join(root, "apps/example/ui");
  mkdirSync(directory, { recursive: true });
  writeFileSync(path.join(directory, "README.md"), "existing frontend");
  await assert.rejects(run(root, "add", "app", "example"), /already exists|not empty/);
  assert.equal(existsSync(path.join(root, "lib/example-lib")), false);
  writeFileSync(path.join(root, ".code-studio/frontend.json"), '{"formatVersion":2}');
  assert.throws(() => resolveFrontendConfig(root), /formatVersion/);
});

test("published infrastructure also scaffolds the frontend independently", async (t) => {
  const root = workspace(t);
  await run(root, "init", "--skip-studio", "--infra", "published", "--app", "example");
  assert.equal(readConfig(root).template, "yudao");
  assert.match(readFileSync(path.join(root, "apps/example/module.yaml"), "utf8"), /bom: \$libs\.addzero\.platform\.bom/);
});

test("init app contributor and module-name conflicts fail before changing workspace defaults", async (t) => {
  for (const existing of ["orders", "shared/orders"]) {
    const root = workspace(t);
    await run(root, "init", "--skip-studio", "--frontend", "none", "--app-title", "Before");
    await run(root, "add", "library", existing);
    const file = path.join(root, ".code-studio/frontend.json");
    const before = readFileSync(file, "utf8");
    await assert.rejects(run(root, "init", "--skip-studio", "--app", "orders", "--app-title", "After"), /already exists/);
    assert.equal(readFileSync(file, "utf8"), before);
    assert.equal(existsSync(path.join(root, "apps/orders")), false);
  }
});

test("system page packages and their APIs preserve canonical source bytes with deterministic provenance", async (t) => {
  const root = workspace(t);
  await run(root, "init", "--skip-studio", "--app", "example");
  await run(root, "add", "app", "second");
  const directory = path.join(root, "apps/example/ui");
  const manifestFile = "src/page-packages/manifest.json";
  const manifestSource = readFileSync(path.join(directory, manifestFile), "utf8");
  assert.equal(readFileSync(path.join(root, "apps/second/ui", manifestFile), "utf8"), manifestSource);
  const manifest = JSON.parse(manifestSource);
  assert.equal(manifest.formatVersion, 1);
  assert.deepEqual(manifest.packages, [
    { feature: "file", source: "packages/system/system-file" },
    { feature: "foundation", source: "packages/system/system-foundation" },
    { feature: "logger", source: "packages/system/system-logger" },
    { feature: "user", source: "packages/system/system-user" },
    { feature: "lowcode", source: "packages/common/metadata-service" },
  ]);
  const targets = manifest.files.map((file) => file.target);
  assert.deepEqual(targets, [...targets].sort((left, right) => left.localeCompare(right)));
  assert.equal(new Set(targets).size, targets.length);
  for (const { source, target, sha256 } of manifest.files) {
    const canonical = readFileSync(path.join(SOURCE_ROOT, source));
    assert.deepEqual(readFileSync(path.join(directory, target)), canonical, target);
    assert.equal(sha256, createHash("sha256").update(canonical).digest("hex"), source);
  }
  assert.equal(targets.filter((target) => target.startsWith("src/api/")).length, 15);
  assert.ok(targets.includes("src/api/system/permission/index.ts"));
  assert.ok(targets.includes("src/api/system/dict/dict.data.ts"));
  assert.ok(targets.includes("src/api/system/loginLog/index.ts"));
  assert.ok(targets.includes("src/page-packages/user/src/views/Profile/PersonalCenter.vue"));
  assert.equal(targets.some((target) => /socialUser/i.test(target)), false);
  assert.equal(existsSync(path.join(directory, "src/api/system/user/profile.ts")), false);
  const routeEntries = targets.filter((target) => target.endsWith("/index.vue"));
  const components = routeEntries.map((target) => target.split("/src/views/")[1].replace(/\.vue$/, ""));
  assert.deepEqual(components, [
    "infra/file/index", "infra/fileConfig/index", "infra/config/index",
    "system/dict/data/index", "system/dict/index", "system/post/index",
    "infra/apiAccessLog/index", "infra/apiErrorLog/index", "system/loginlog/index", "system/operatelog/index",
    "infra/metadata/api-docs/index", "infra/metadata/application/index", "infra/metadata/constant/index", "infra/metadata/contract/index",
    "infra/metadata/convention/index", "infra/metadata/dictionary/index", "infra/metadata/dto/index",
    "infra/metadata/function/index", "infra/metadata/index", "infra/metadata/library/index",
    "system/dept/index", "system/menu/index", "system/role/index", "system/user/index",
  ]);
  assert.ok(targets.some((target) => target.endsWith("UserForm.vue")));
  assert.ok(targets.some((target) => target.endsWith("ApiErrorLogDetail.vue")));
  assert.equal(routeEntries.some((target) => /Form|Detail|Profile/.test(target)), false);
});

test("missing canonical page sources fail init before any workspace files are written", async (t) => {
  const root = workspace(t);
  const checkout = workspace(t);
  const packageDirectory = path.join(checkout, "packages/common/cli");
  const sourcePackage = path.join(SOURCE_ROOT, "packages/common/cli");
  mkdirSync(packageDirectory, { recursive: true });
  cpSync(path.join(sourcePackage, "src"), path.join(packageDirectory, "src"), { recursive: true });
  cpSync(path.join(sourcePackage, "package.json"), path.join(packageDirectory, "package.json"));
  cpSync(path.join(sourcePackage, "templates/application-host"), path.join(packageDirectory, "templates/application-host"), { recursive: true });
  const menuCatalog = "templates/admin-shell/src/features/navigation/catalog.mjs";
  mkdirSync(path.dirname(path.join(packageDirectory, menuCatalog)), { recursive: true });
  cpSync(path.join(sourcePackage, menuCatalog), path.join(packageDirectory, menuCatalog));
  const loginModel = "templates/admin-shell/src/features/login/config.mjs";
  mkdirSync(path.dirname(path.join(packageDirectory, loginModel)), { recursive: true });
  cpSync(path.join(sourcePackage, loginModel), path.join(packageDirectory, loginModel));
  const userSeed = "lib/system/user/src/main/resources/db/migration/V20260702_170700__system_user_initial_data.sql";
  mkdirSync(path.dirname(path.join(checkout, userSeed)), { recursive: true });
  cpSync(path.join(SOURCE_ROOT, userSeed), path.join(checkout, userSeed));
  symlinkSync(path.join(sourcePackage, "node_modules"), path.join(packageDirectory, "node_modules"), "dir");
  const { main: incompleteMain } = await import(pathToFileURL(path.join(packageDirectory, "src/cli.js")).href);
  await assert.rejects(
    incompleteMain(["init", "--skip-studio", "--app", "example"], { cwd: root, env: {}, output: () => {} }),
    (error) => {
      assert.match(error.message, /Frontend page package sources are missing from the CLI checkout/);
      const missing = error.message.split("\n").slice(1);
      assert.deepEqual(missing, [...missing].sort());
      assert.ok(missing.includes("packages/system/system-user/src/views/system/user/index.vue"));
      assert.ok(missing.includes("packages/system/system-api/src/system/user/index.ts"));
      return true;
    },
  );
  assert.deepEqual(readdirSync(root), []);
});

test("data mode defaults remain backward compatible and validate stored values", async (t) => {
  const root = workspace(t);
  await run(root, "init", "--skip-studio");
  const file = path.join(root, ".code-studio/frontend.json");
  const config = JSON.parse(readFileSync(file, "utf8"));
  delete config.defaults.dataMode;
  writeFileSync(file, JSON.stringify(config));
  assert.equal(resolveFrontendConfig(root).defaults.dataMode, "api");
  config.defaults.dataMode = "api";
  writeFileSync(file, JSON.stringify(config));
  await run(root, "add", "app", "example");
  assert.equal(readConfig(root).dataMode, "api");
  config.defaults.dataMode = "unknown";
  writeFileSync(file, JSON.stringify(config));
  assert.throws(() => resolveFrontendConfig(root), /dataMode must be demo or api/);
});


test("login assets and exported configuration survive later application generation", async (t) => {
  const root = workspace(t);
  const assets = workspace(t);
  const image = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"/>');
  writeFileSync(path.join(assets, "background.svg"), image);
  const loginFile = path.join(assets, "login.json");
  writeFileSync(loginFile, JSON.stringify({ layout: "centered", backgroundType: "image", backgroundImage: "background.svg", heroImage: `data:image/svg+xml;base64,${image.toString("base64")}`, showTenant: true, showHero: false }));
  await run(root, "init", "--skip-studio", "--app", "example", "--login-config", loginFile, "--login-title", "专属登录");
  const first = readConfig(root).login;
  assert.equal(first.layout, "centered");
  assert.equal(first.formTitle, "专属登录");
  assert.equal(first.showTenant, true);
  assert.equal(first.backgroundImage, "/login-background.svg");
  assert.equal(first.heroImage, "/login-hero.svg");
  rmSync(path.join(assets, "background.svg"));
  await run(root, "add", "app", "second", "--login-layout", "split");
  assert.equal(readConfig(root, "second").login.layout, "split");
  assert.deepEqual(readFileSync(path.join(root, "apps/second/ui/public/login-background.svg")), image);
  assert.deepEqual(readFileSync(path.join(root, "apps/second/ui/public/login-hero.svg")), image);
  await run(root, "add", "app", "third");
  assert.deepEqual(readConfig(root, "third").login, first);
});

test("invalid login configuration fails before mutation and dry run owns no assets", async (t) => {
  const root = workspace(t);
  const input = workspace(t);
  const file = path.join(input, "login.json");
  for (const config of [{ layout: "unknown" }, { showTenant: "true" }, { backgroundOverlay: 2 }, { heroImage: "javascript:alert(1)" }, { captchaEnabled: false }, null]) {
    writeFileSync(file, JSON.stringify(config));
    await assert.rejects(run(root, "init", "--skip-studio", "--login-config", file), /login configuration/);
    assert.deepEqual(readdirSync(root), []);
  }
  await assert.rejects(run(root, "init", "--skip-studio", "--login-background", "missing.png"), /does not exist/);
  assert.deepEqual(readdirSync(root), []);
  writeFileSync(file, JSON.stringify({ backgroundImage: "data:image/png;base64,aGVsbG8=", backgroundType: "image" }));
  const output = await run(root, "init", "--skip-studio", "--app", "example", "--login-config", file, "--dry-run");
  assert.match(output, /would write .*login-background.png/);
  assert.deepEqual(readdirSync(root), []);
  await run(root, "init", "--skip-studio", "--app", "backend", "--frontend", "none", "--login-background", "missing.png");
  assert.equal(existsSync(path.join(root, "apps/backend/ui")), false);
});
