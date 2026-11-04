import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { hash } from "bcryptjs";

export const ADMINISTRATOR_OPTIONS = ["admin-username", "admin-password", "admin-password-env"];
export const ADMINISTRATOR_FILE =
  "src/main/resources/db/migration/V20260702_170699__initialize_administrator.sql";
export const SQLITE_ADMINISTRATOR_FILE =
  "src/main/resources/db/migration-sqlite/V20260926_130000__initialize_administrator.sql";

const USER_SEED = new URL(
  "../../../../lib/system/user/src/main/resources/db/migration/V20260702_170700__system_user_initial_data.sql",
  import.meta.url,
);
let preinstalledUsernames;

function invalidSeed() {
  return new Error("preinstalled system account seed has unsupported SQL syntax");
}

// 仅解析种子的字面量列表；引号内的逗号、括号和成对单引号不参与分隔。
function splitSqlValues(source) {
  const values = [];
  let start = 0;
  let quoted = false;
  let depth = 0;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === "'") {
      if (quoted && source[index + 1] === "'") {
        index += 1;
        continue;
      }
      quoted = !quoted;
      continue;
    }
    if (quoted) {
      continue;
    }
    if (character === "(") {
      depth += 1;
    }
    if (character === ")") {
      depth -= 1;
    }
    if (depth < 0) {
      throw invalidSeed();
    }
    if (character === "," && depth === 0) {
      values.push(source.slice(start, index).trim());
      start = index + 1;
    }
  }
  values.push(source.slice(start).trim());
  if (quoted || depth !== 0 || values.some((value) => !value)) {
    throw invalidSeed();
  }
  return values;
}

function readSqlLiteral(value) {
  if (/^NULL$/i.test(value)) {
    return null;
  }
  if (/^-?\d+$/.test(value) && Number.isSafeInteger(Number(value))) {
    return Number(value);
  }
  if (/^'(?:[^']|'')*'$/s.test(value)) {
    return value.slice(1, -1).replaceAll("''", "'");
  }
  throw invalidSeed();
}

// 名称从既有种子推导，避免复制名单；种子结构变化必须明确失败，不能静默漏检。
export function readSeededAccountUsernames(source) {
  const statement = source.match(
    /^\s*INSERT\s+INTO\s+"system_users"\s*\(([^)]+)\)\s+VALUES\s*([\s\S]*?)\s+ON\s+CONFLICT\s+DO\s+NOTHING\s*;/i,
  );
  if (!statement) {
    throw invalidSeed();
  }
  const columns = splitSqlValues(statement[1]).map((column) => {
    const match = column.match(/^"([A-Za-z_][A-Za-z0-9_]*)"$/);
    if (!match) {
      throw invalidSeed();
    }
    return match[1];
  });
  const idIndex = columns.indexOf("id");
  const usernameIndex = columns.indexOf("username");
  if (idIndex < 0 || usernameIndex < 0 || new Set(columns).size !== columns.length) {
    throw invalidSeed();
  }
  const usernames = new Set();
  for (const row of splitSqlValues(statement[2])) {
    if (!row.startsWith("(") || !row.endsWith(")")) {
      throw invalidSeed();
    }
    const values = splitSqlValues(row.slice(1, -1)).map(readSqlLiteral);
    const id = values[idIndex];
    const username = values[usernameIndex];
    if (
      values.length !== columns.length ||
      !Number.isSafeInteger(id) ||
      typeof username !== "string" ||
      !username
    ) {
      throw invalidSeed();
    }
    if (id !== 1) {
      usernames.add(username);
    }
  }
  return usernames;
}

// 凭据仅生成服务端迁移使用的 bcrypt 摘要，不进入前端配置或构建资源。
export function administratorInput(values, env) {
  const username = values["admin-username"] ?? "admin";
  if (!/^[A-Za-z0-9_.@-]{1,30}$/.test(username)) {
    throw new Error("--admin-username must contain 1-30 letters, digits, _, ., @ or -");
  }
  if (values["admin-password"] !== undefined && values["admin-password-env"] !== undefined) {
    throw new Error("use only one of --admin-password and --admin-password-env");
  }
  const environmentName = values["admin-password-env"];
  if (environmentName !== undefined && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(environmentName)) {
    throw new Error("--admin-password-env must name an environment variable");
  }
  const password = environmentName === undefined ? values["admin-password"] : env[environmentName];
  if (environmentName !== undefined && password === undefined) {
    throw new Error("the environment variable named by --admin-password-env is not set");
  }
  if (
    password !== undefined &&
    (typeof password !== "string" ||
      password.length < 6 ||
      Buffer.byteLength(password, "utf8") > 72 ||
      /[\x00-\x1f\x7f]/.test(password))
  ) {
    throw new Error(
      "administrator password must contain at least 6 characters, at most 72 UTF-8 bytes, and no control characters",
    );
  }
  preinstalledUsernames ??= readSeededAccountUsernames(readFileSync(USER_SEED, "utf8"));
  if (preinstalledUsernames.has(username)) {
    throw new Error("administrator username conflicts with a preinstalled system account");
  }
  return { username, password };
}

function sqlString(value) {
  return `'${value.replaceAll("'", "''")}'`;
}

function administratorMigration(username, passwordHash) {
  return `-- 此版本为应用管理员初始化预留：位于角色与关联表创建之后、170700 历史用户种子之前。
-- 只在用户表为空时建立初始管理员；已有账号与角色授权保持原样。
-- 此阶段沿用旧状态语义 0，后续 V20260818_005000 会统一转换为启用状态 1。
WITH inserted_administrator AS (
    INSERT INTO "system_users" (
        "id", "tenant_id", "username", "password", "nickname", "status", "create_time", "update_time"
    )
    SELECT 1, 1, ${sqlString(username)}, ${sqlString(passwordHash)}, '管理员', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    WHERE NOT EXISTS (SELECT 1 FROM "system_users")
    ON CONFLICT DO NOTHING
    RETURNING "id"
)
INSERT INTO "system_user_role" ("user_id", "role_id")
SELECT "id", 1 FROM inserted_administrator
ON CONFLICT DO NOTHING;
`;
}

export async function administratorFiles(applicationDirectory, input, dryRun) {
  const generatedPassword =
    input.password === undefined && !dryRun ? randomBytes(18).toString("base64url") : undefined;
  const passwordHash = dryRun
    ? "<generated at initialization>"
    : await hash(input.password ?? generatedPassword, 12);
  return {
    migrationFile: path.join(applicationDirectory, ADMINISTRATOR_FILE),
    content: administratorMigration(input.username, passwordHash),
    sqliteMigrationFile: path.join(applicationDirectory, SQLITE_ADMINISTRATOR_FILE),
    sqliteContent: sqliteAdministratorMigration(input.username, passwordHash),
    generatedPassword,
  };
}

function sqliteAdministratorMigration(username, passwordHash) {
  return `-- 仅在空用户表创建管理员，使用与 PostgreSQL 相同的 BCrypt 摘要。
-- 临时表保存本次插入范围，已有用户不会被补授超级管理员角色。
CREATE TEMP TABLE studio_initial_administrator (id INTEGER PRIMARY KEY);
INSERT INTO studio_initial_administrator SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM system_users);
INSERT INTO system_users (id, tenant_id, username, password, nickname, status, user_type, create_time, update_time)
SELECT id, 1, ${sqlString(username)}, ${sqlString(passwordHash)}, '管理员', 1, 2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM studio_initial_administrator;
INSERT INTO system_user_role (user_id, role_id) SELECT id, 1 FROM studio_initial_administrator;
DROP TABLE studio_initial_administrator;
`;
}
