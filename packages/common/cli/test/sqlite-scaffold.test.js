import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { compare } from "bcryptjs";
import { administratorFiles } from "../src/administrator.js";
import { applicationNavigationFiles, SQLITE_APPLICATION_NAVIGATION_FILE } from "../src/navigation.js";
import { createDefaultMenus } from "../templates/admin-shell/src/features/navigation/catalog.mjs";

function database(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const migrations = [];
  for (const name of ["area", "file", "foundation", "logger", "message", "sms", "tenant", "user"]) {
    const directory = new URL(`../../../../lib/system/${name}/src/main/resources/db/migration-sqlite/`, import.meta.url);
    for (const file of readdirSync(directory)) migrations.push([file, readFileSync(new URL(file, directory), "utf8")]);
  }
  for (const [, sql] of migrations.sort(([left], [right]) => left.localeCompare(right))) migrate(db, sql);
  return db;
}

function migrate(db, sql) {
  db.exec("BEGIN");
  try { db.exec(sql); db.exec("COMMIT"); }
  catch (error) { db.exec("ROLLBACK"); throw error; }
}

test("SQLite default schemas, administrator and navigation form one working initialization", async (t) => {
  const db = database(t);
  assert.deepEqual(db.prepare("SELECT value, label FROM system_dict_data WHERE dict_type = 'common_status' ORDER BY sort").all().map(row => ({ ...row })), [
    { value: "0", label: "关闭" }, { value: "1", label: "开启" },
  ]);
  const admin = await administratorFiles("/app", { username: "owner", password: "desktop-test-password" }, false);
  migrate(db, admin.sqliteContent);
  const user = db.prepare("SELECT * FROM system_users").get();
  assert.equal(user.username, "owner");
  assert.equal(user.status, 1);
  assert.equal(user.user_type, 2);
  assert.equal(await compare("desktop-test-password", user.password), true);
  assert.ok(admin.content.includes(user.password));
  assert.equal(db.prepare("SELECT role_id FROM system_user_role WHERE user_id = ?").get(user.id).role_id, 1);
  const menus = applicationNavigationFiles("/app").get(path.join("/app", SQLITE_APPLICATION_NAVIGATION_FILE));
  migrate(db, menus);
  assert.equal(db.prepare("SELECT count(*) AS n FROM system_menu").get().n, createDefaultMenus().length);
  db.exec("UPDATE system_menu SET name = 'custom', visible = 0 WHERE path = '/home'");
  migrate(db, menus);
  assert.deepEqual({ ...db.prepare("SELECT name, visible FROM system_menu WHERE path = '/home'").get() }, { name: "custom", visible: 0 });
  migrate(db, admin.sqliteContent);
  assert.equal(db.prepare("SELECT count(*) AS n FROM system_users").get().n, 1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM system_user_role").get().n, 1);
});

test("SQLite initialization never grants an existing user administrator privileges", async (t) => {
  const db = database(t);
  db.exec("INSERT INTO system_users(id, username, status, user_type, create_time) VALUES (1, 'existing', 1, 2, CURRENT_TIMESTAMP)");
  const admin = await administratorFiles("/app", { username: "owner", password: "desktop-test-password" }, false);
  migrate(db, admin.sqliteContent);
  assert.equal(db.prepare("SELECT count(*) AS n FROM system_user_role").get().n, 0);
  assert.equal(db.prepare("SELECT username FROM system_users").get().username, "existing");
});

test("SQLite navigation rejects reserved ID collisions transactionally", (t) => {
  const db = database(t);
  db.exec("INSERT INTO system_menu(id, name, path, type, status, sort, create_time) VALUES (9000000000001, 'custom', '/custom', 1, 1, 1, CURRENT_TIMESTAMP)");
  const menus = applicationNavigationFiles("/app").get(path.join("/app", SQLITE_APPLICATION_NAVIGATION_FILE));
  assert.throws(() => migrate(db, menus), /CHECK constraint failed/);
  assert.equal(db.prepare("SELECT count(*) AS n FROM system_menu").get().n, 1);
});
