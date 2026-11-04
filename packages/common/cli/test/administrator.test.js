import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { compare } from "bcryptjs";
import {
  ADMINISTRATOR_FILE,
  administratorFiles,
  administratorInput,
  readSeededAccountUsernames,
} from "../src/administrator.js";
import { main } from "../src/cli.js";

function workspace(t) {
  const root = mkdtempSync(path.join(tmpdir(), "admin-migration-scaffold-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
async function run(root, args, env = {}) {
  const lines = [];
  // 本组只验证凭据生成，不克隆平台源码；发布模式提供真实的外部贡献者契约。
  const command =
    args[0] === "init" && !args.includes("--infra") ? [...args, "--infra", "published"] : args;
  await main(command, { cwd: root, env: { CODE_STUDIO_LAYOUT: "legacy", ...env }, output: (line) => lines.push(line) });
  return lines.join("\n");
}
function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? files(file) : [file];
  });
}
function migration(root, application) {
  const file = path.join(root, "apps", application, ADMINISTRATOR_FILE);
  const content = readFileSync(file, "utf8");
  const passwordHash = content.match(/'(\$2[aby]\$12\$[./A-Za-z0-9]{53})'/)?.[1];
  assert.ok(passwordHash, "migration must contain a bcrypt cost 12 hash");
  return { file, content, passwordHash };
}

test("seed account reader follows columns and handles quoted commas and escaped quotes", () => {
  const source = `INSERT INTO "system_users" ("nickname", "username", "id", "remark") VALUES
    ('root', 'initial-admin', 1, NULL),
    ('name, with (punctuation)', 'operator', 42, 'owner''s note'),
    ('reader', 'o''hara', 43, NULL)
  ON CONFLICT DO NOTHING;
  INSERT INTO "system_user_role" ("user_id", "role_id") VALUES (1, 1) ON CONFLICT DO NOTHING;`;
  assert.deepEqual(readSeededAccountUsernames(source), new Set(["operator", "o'hara"]));
  for (const invalid of [
    source.replace('"id", "remark"', '"username", "remark"'),
    source.replace("43, NULL", "43"),
    source.replace("43, NULL", "43, CURRENT_TIMESTAMP"),
    source.replace("'operator'", "'unclosed"),
    source.replace("'operator'", "NULL"),
    source.replace("43, NULL)", "43, NULL"),
  ]) {
    assert.throws(() => readSeededAccountUsernames(invalid), /unsupported SQL syntax/);
  }
});

test("conflicting seeded usernames are rejected before any workspace writes", async (t) => {
  const source = readFileSync(
    new URL(
      "../../../../lib/system/user/src/main/resources/db/migration/V20260702_170700__system_user_initial_data.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const [conflictingUsername] = readSeededAccountUsernames(source);
  assert.ok(conflictingUsername);
  assert.equal(administratorInput({}, {}).username, "admin");
  assert.equal(administratorInput({ "admin-username": "owner" }, {}).username, "owner");
  const root = workspace(t);
  const password = "collision-secret-123";
  for (const args of [
    ["init", "--skip-studio", "--app", "example"],
    ["add", "app", "example"],
  ]) {
    await assert.rejects(
      run(root, [...args, "--admin-username", conflictingUsername, "--admin-password", password]),
      (error) => {
        assert.equal(
          error.message,
          "administrator username conflicts with a preinstalled system account",
        );
        assert.equal(error.message.includes(password), false);
        return true;
      },
    );
    assert.deepEqual(readdirSync(root), []);
  }
});

test("administrator migration occupies the reserved Flyway slot and grants only a freshly inserted account", async () => {
  const result = await administratorFiles(
    "/example/application",
    { username: "owner", password: "example-password" },
    false,
  );
  assert.equal(result.migrationFile, path.join("/example/application", ADMINISTRATOR_FILE));
  assert.match(
    ADMINISTRATOR_FILE,
    /^src\/main\/resources\/db\/migration\/V20260702_170699__initialize_administrator\.sql$/,
  );
  assert.match(result.content, /170700 历史用户种子之前/);
  assert.match(result.content, /WITH inserted_administrator AS \(/);
  assert.match(
    result.content,
    /SELECT 1, 1, 'owner', '\$2[aby]\$12\$[./A-Za-z0-9]{53}', '管理员', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP/,
  );
  assert.match(result.content, /WHERE NOT EXISTS \(SELECT 1 FROM "system_users"\)/);
  assert.match(result.content, /RETURNING "id"/);
  assert.match(
    result.content,
    /INSERT INTO "system_user_role" \("user_id", "role_id"\)\nSELECT "id", 1 FROM inserted_administrator\nON CONFLICT DO NOTHING;/,
  );
  assert.doesNotMatch(result.content, /\bUPDATE\b|\bDELETE\b|\bTRUNCATE\b/);
  assert.equal(result.content.includes("example-password"), false);
  const source = fileURLToPath(
    new URL("../../../../lib/system/user/src/main/resources/db/migration/", import.meta.url),
  );
  const versions = [
    "V1000.911571664__model_jimmer_generated.sql",
    "V20260702_170600__system_role_initial_data.sql",
    "V20260702_170650__system_user_association_tables.sql",
    path.basename(ADMINISTRATOR_FILE),
    "V20260702_170700__system_user_initial_data.sql",
    "V20260818_005000__system_identity_status_semantics.sql",
  ];
  assert.deepEqual(
    [...versions].sort(new Intl.Collator("en", { numeric: true }).compare),
    versions,
  );
  for (const name of versions.filter((name) => name !== path.basename(ADMINISTRATOR_FILE))) {
    assert.equal(existsSync(path.join(source, name)), true, name);
  }
  const statusMigration = readFileSync(path.join(source, versions.at(-1)), "utf8");
  assert.match(statusMigration, /WHEN 0 THEN 1/);
});

test("SQL rendering escapes string literals and dry-run rendering contains no password", async () => {
  const input = { username: "owner's", password: "owner's-$password" };
  const result = await administratorFiles("/example/application", input, true);
  assert.match(result.content, /'owner''s'/);
  assert.equal(result.content.includes(input.password), false);
  assert.equal(result.generatedPassword, undefined);
  assert.deepEqual(await administratorFiles("/example/application", input, true), result);
  assert.throws(() => administratorInput({ "admin-username": input.username }, {}));
});

test("init writes a bcrypt administrator migration without plaintext or frontend credential leakage and preserves it on reinit", async (t) => {
  const root = workspace(t);
  const password = "Example's-$secret-2026";
  const output = await run(root, [
    "init",
    "--skip-studio",
    "--app",
    "example",
    "--admin-username",
    "owner",
    "--admin-password",
    password,
  ]);
  const account = migration(root, "example");
  assert.match(account.content, /'owner'/);
  assert.equal(await compare(password, account.passwordHash), true);
  assert.equal(await compare("wrong-password", account.passwordHash), false);
  assert.equal(output.includes(password), false);
  assert.equal(output.includes(account.passwordHash), false);
  for (const file of files(root)) {
    assert.equal(readFileSync(file).includes(Buffer.from(password)), false, file);
  }
  for (const file of files(path.join(root, "apps/example/ui"))) {
    assert.equal(readFileSync(file).includes(Buffer.from(account.passwordHash)), false, file);
  }
  assert.equal(existsSync(path.join(root, "apps/example/.code-studio/admin.json")), false);
  assert.doesNotMatch(
    readFileSync(path.join(root, ".gitignore"), "utf8"),
    /\.code-studio\/admin\.json/,
  );
  await run(root, ["init", "--yes", "--skip-studio"]);
  assert.equal(readFileSync(account.file, "utf8"), account.content);
  await assert.rejects(
    run(root, ["add", "app", "example", "--admin-password", "new-password"]),
    /already exists|not empty/,
  );
  assert.equal(readFileSync(account.file, "utf8"), account.content);
});

test("add app supports environment passwords and generates independent passwords shown once", async (t) => {
  const root = workspace(t);
  await run(root, ["init", "--skip-studio"]);
  const provided = "environment-test-123";
  const output = await run(
    root,
    [
      "add",
      "app",
      "first",
      "--admin-username",
      "operator",
      "--admin-password-env",
      "INITIAL_PASSWORD",
    ],
    { INITIAL_PASSWORD: provided },
  );
  const account = migration(root, "first");
  assert.match(account.content, /'operator'/);
  assert.equal(await compare(provided, account.passwordHash), true);
  assert.equal(output.includes(provided), false);
  const passwords = [];
  for (const name of ["second", "third"]) {
    const generated = await run(root, ["add", "app", name]);
    const password = generated.match(/Generated administrator password \(shown once\): (\S+)/)?.[1];
    assert.ok(password?.length >= 20);
    const account = migration(root, name);
    assert.equal(await compare(password, account.passwordHash), true);
    assert.equal(account.content.includes(password), false);
    passwords.push(password);
  }
  assert.notEqual(passwords[0], passwords[1]);
});

test("invalid admin options fail before mutation and dry run writes no migration or password", async (t) => {
  const root = workspace(t);
  for (const args of [
    ["init", "--skip-studio", "--admin-username", "owner"],
    ["init", "--skip-studio", "--app", "example", "--admin-username", ""],
    ["init", "--skip-studio", "--app", "example", "--admin-username", "owner' OR 1=1"],
    ["init", "--skip-studio", "--app", "example", "--admin-password", "short"],
    ["init", "--skip-studio", "--app", "example", "--admin-password", "密".repeat(25)],
    ["init", "--skip-studio", "--app", "example", "--admin-password", "line\nbreak"],
    ["init", "--skip-studio", "--app", "example", "--admin-password-env", "MISSING"],
    [
      "init",
      "--skip-studio",
      "--app",
      "example",
      "--admin-password",
      "secret123",
      "--admin-password-env",
      "SECRET",
    ],
    ["add", "library", "example", "--admin-password", "secret123"],
  ]) {
    await assert.rejects(run(root, args));
    assert.deepEqual(readdirSync(root), []);
  }
  const output = await run(root, [
    "init",
    "--skip-studio",
    "--app",
    "example",
    "--dry-run",
    "--admin-password",
    "dry-run-secret",
  ]);
  assert.match(
    output,
    /would write .*src\/main\/resources\/db\/migration\/V20260702_170699__initialize_administrator\.sql/,
  );
  assert.equal(output.includes("dry-run-secret"), false);
  assert.equal(output.includes("Generated administrator password"), false);
  assert.deepEqual(readdirSync(root), []);
  assert.equal(existsSync(path.join(root, "apps")), false);
});

test("backend administrator options are permitted with API and disabled frontend defaults", async (t) => {
  for (const [template, dataMode] of [
    ["yudao", "api"],
    ["none", "demo"],
  ]) {
    const root = workspace(t);
    await run(root, ["init", "--skip-studio"]);
    const defaultsFile = path.join(root, ".code-studio/frontend.json");
    const defaults = JSON.parse(readFileSync(defaultsFile, "utf8"));
    defaults.template = template;
    defaults.defaults.dataMode = dataMode;
    writeFileSync(defaultsFile, JSON.stringify(defaults));
    for (const [command, application] of [
      ["init", "initialized"],
      ["add", "added"],
    ]) {
      const args =
        command === "init"
          ? ["init", "--skip-studio", "--app", application]
          : ["add", "app", application];
      await run(root, [...args, "--admin-password", "example-password"]);
      const account = migration(root, application);
      assert.equal(await compare("example-password", account.passwordHash), true);
      assert.equal(existsSync(path.join(root, "apps", application, "ui")), template !== "none");
    }
  }
  const root = workspace(t);
  await run(root, [
    "init",
    "--skip-studio",
    "--app",
    "backend",
    "--frontend",
    "none",
    "--admin-password",
    "backend-password",
  ]);
  const account = migration(root, "backend");
  assert.equal(await compare("backend-password", account.passwordHash), true);
  assert.equal(existsSync(path.join(root, "apps/backend/ui")), false);
});
