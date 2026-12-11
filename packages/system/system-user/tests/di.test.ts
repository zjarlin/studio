import { afterEach, describe, expect, test } from 'bun:test'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBackend } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { openTestDatabase, type TestDatabase } from './support/grm.ts'
import {
  DeptReadService,
  DeptTreeWriteService,
  DeptWriteService,
  MENU_CATALOG_LOCK,
  MenuCatalogService,
  MenuReadService,
  MenuTreeWriteService,
  MenuWriteService,
  RoleExcelService,
  RoleReadService,
  RoleWriteService,
  UserExcelService,
  UserPreferenceService,
  UserReadService,
  UserRegistrationService,
  UserWriteService,
} from '../backend/index.ts'
import { AUTH_PASSWORD_PORT, RegistrationProvider } from '@zjarlin/system-auth/backend'

/**
 * `system/user` 的 **DI 装配**测试。
 *
 * ## 为什么这个文件必须有
 *
 * 迁移前本包的十个服务全是 `new XxxService(db)` 手工拼装（宿主
 * `backend-ts/src/app/host/system-service.ts` 与 `app/assembly.ts` 里各一处）。那个形态下
 * 业务用例全绿**不能**证明宿主装配是对的 —— 它们自己也 `new`，根本不走容器。
 * 本轮改成 `@Single()` + `@inject(GRM_DB)`、宿主改成 `root.di.get(...)` 之后，
 * 「容器里有没有这一份」「注入的是不是宿主绑的那条连接」成了必须单独断言的契约。
 *
 * 少了这个文件，以后有人把 `@inject(GRM_DB)` 写掉、或者给某个服务补一个没有
 * `@unmanaged()` 的可选构造参数，症状是**宿主启动即崩**而不是某条业务用例红：
 *
 * ```
 * Found unexpected missing metadata on type "MenuWriteService"
 * ```
 *
 * 抛在桥接构造期 —— 那时所有 `@Single` 都还没装配，报错文案不指向任何业务代码。
 *
 * ## 四条断言各自钉一个坑
 *
 * 1. 十个服务都能 `get` 到，且两次 `get` 是同一个对象（`@Single` 写成 `@Component`
 *    时业务用例照样全绿，但每条 `create` 会多建一份契约解析器与它的进程级缓存）。
 * 2. 换掉 `GRM_DB` 之后**新解析**的实例读新连接、**已解析**的仍读旧连接 ——
 *    这是 `bindInstance` 的语义，也是宿主「先绑定、再 `get`」的理由。
 * 3. 目录同步的锁来自 {@link MENU_CATALOG_LOCK}：绑一把「永远占用」的锁之后
 *    `synchronize()` 必须抛「菜单目录正在同步，请重试」。服务内部若写死
 *    `new InProcessMenuCatalogLock()`，这一条会红。
 * 4. 可选构造参数都标了 `@unmanaged()`：这两条一旦少标，桥接构造期就抛，
 *    所以「能 `get` 到」本身就是判据。
 */

/**
 * 假的口令端口：`PasswordVerifier & PasswordHasher` 两位（`verify` + `hash`）。
 *
 * 用假的而不是 `Bun.password`：这一份用例只验装配，摘要算法是 `system-auth`
 * 的事，而 bcrypt 会让本文件慢 200ms 且断言不出任何东西。
 */
const FAKE_PASSWORD_PORT = {
  async hash(raw: string): Promise<string> {
    return `hashed:${raw}`
  },
  async verify(raw: string, encoded: string): Promise<boolean> {
    return encoded === `hashed:${raw}`
  },
}

const opened: TestDatabase[] = []

afterEach(async () => {
  while (opened.length > 0) {
    await opened.pop()?.dispose()
  }
})

/**
 * 只建**表结构**、不塞种子行。
 *
 * 四条断言都不靠数据：第 2 条要的是「换绑定之后读的是新连接」，所以故意留空库 ——
 * 两边的判据是**对象身份**与行内容，不是行数；空库让「读到 0 行」不会与
 * 「读错了表」混在一起。第 3 条的锁在发语句之前就拒绝了，也不需要数据。
 *
 * 列集合照真库（`\d system_menu` / `\d system_dept` / `\d system_role` 的子集，
 * 只保留读侧投影真正用到的列）—— 多建列会让「哪一列被读了」看不出来。
 */
const EMPTY_SCHEMA = `
CREATE TABLE system_menu (
  create_time TEXT NOT NULL, update_time TEXT, id INTEGER PRIMARY KEY,
  updater INTEGER, creator INTEGER, name TEXT NOT NULL, permission TEXT,
  type INTEGER NOT NULL, sort INTEGER NOT NULL, parent_id INTEGER, path TEXT,
  icon TEXT, component TEXT, component_name TEXT,
  visible INTEGER, keep_alive INTEGER
);
CREATE TABLE system_menu_metadata (
  id TEXT PRIMARY KEY, application TEXT NOT NULL, menu_id INTEGER NOT NULL UNIQUE,
  defaults TEXT NOT NULL, overrides TEXT NOT NULL, applied TEXT NOT NULL, active INTEGER NOT NULL
);
CREATE TABLE system_dept (
  create_time TEXT NOT NULL, update_time TEXT, id INTEGER PRIMARY KEY,
  updater INTEGER, creator INTEGER, name TEXT NOT NULL, parent_id INTEGER,
  sort INTEGER NOT NULL, status INTEGER NOT NULL, tenant_id INTEGER
);
CREATE TABLE system_role (
  create_time TEXT NOT NULL, update_time TEXT, id INTEGER PRIMARY KEY,
  updater INTEGER, creator INTEGER, name TEXT, code TEXT NOT NULL,
  data_scope INTEGER, status INTEGER NOT NULL, tenant_id INTEGER, remark TEXT,
  data_scope_dept_ids TEXT
);
CREATE TABLE system_user_preference (
  user_id INTEGER NOT NULL, application TEXT NOT NULL, value TEXT NOT NULL,
  PRIMARY KEY (user_id, application)
);
-- 部门 / 角色两侧的读仍要把 status 翻成 status_dictText（真库里的
-- common_status 字典）。缺这张表时它们会在字典查询那一步报
-- no such table: system_dict_data —— 空表就够：没有标签时服务回落到原值。
-- 菜单侧已无 status 列（迁移 20261124.120000 删除），不再需要这张字典。
CREATE TABLE system_dict_data (
  id INTEGER PRIMARY KEY, dict_type TEXT NOT NULL, label TEXT NOT NULL,
  value TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
);
`

/** 起一个真容器 + 一条真 sql.js 连接，复刻宿主装配的那三步。 */
async function harness(): Promise<{ readonly root: Context; readonly db: Db }> {
  const handle = await openTestDatabase(EMPTY_SCHEMA)
  opened.push(handle)
  const root = new Context()
  await root.plugin(InversifyBackend)
  root.di.bindInstance(GRM_DB, handle.db)
  // 锁不再由宿主 `new`：`DatabaseMenuCatalogLock` 是 `@Single(MENU_CATALOG_LOCK)`
  // + `@inject(GRM_DB)`，容器在 `GRM_DB` 绑好之后自己给出真锁。
  // `UserWriteService` / `UserExcelService` 都要口令摘要能力。用一个**不碰 bcrypt**
  // 的假实现：这一份用例只验装配，摘要算法是 `system-auth` 的事。
  root.di.bindInstance(AUTH_PASSWORD_PORT, FAKE_PASSWORD_PORT)
  return { root, db: handle.db }
}

describe('/system/user 的 DI 装配', () => {
  test('十四个服务都由 @Single() 登记，能 get 到且是单例', async () => {
    const { root } = await harness()

    // 每个类都以**自身**为 token 登记（与 Koin `@Single` 的默认行为一致）。
    // `get` 抛歧义错就说明有人又给同一个 token 绑了第二个实现。
    expect(root.di.get(MenuReadService)).toBeInstanceOf(MenuReadService)
    expect(root.di.get(DeptReadService)).toBeInstanceOf(DeptReadService)
    expect(root.di.get(RoleReadService)).toBeInstanceOf(RoleReadService)
    expect(root.di.get(UserPreferenceService)).toBeInstanceOf(UserPreferenceService)
    expect(root.di.get(MenuWriteService)).toBeInstanceOf(MenuWriteService)
    expect(root.di.get(MenuTreeWriteService)).toBeInstanceOf(MenuTreeWriteService)
    expect(root.di.get(DeptWriteService)).toBeInstanceOf(DeptWriteService)
    expect(root.di.get(DeptTreeWriteService)).toBeInstanceOf(DeptTreeWriteService)
    expect(root.di.get(RoleWriteService)).toBeInstanceOf(RoleWriteService)
    expect(root.di.get(MenuCatalogService)).toBeInstanceOf(MenuCatalogService)
    // 两个 Excel 能力：`RoleExcelService`（`@inject(GRM_DB)` + `@inject(RoleReadService)`）
    // 与 `UserExcelService`（外加 `@inject(UserReadService)` / `@inject(UserWriteService)`
    // / `@inject(AUTH_PASSWORD_PORT)`）。少了它们，两个 Controller 会因「可选的 Excel
    // 形参缺席」在**每条** Excel 请求上抛「未装配」，而读/写两半照样全绿 ——
    // 那种状态只有宿主契约用例能发现。
    expect(root.di.get(RoleExcelService)).toBeInstanceOf(RoleExcelService)
    expect(root.di.get(UserExcelService)).toBeInstanceOf(UserExcelService)

    // 单例：两次 `get` 是同一个对象，且同一个 token 只有一个绑定。
    // 这条不能用业务用例替代 —— `@Single` 写成 transient 时它们照样全绿，
    // 只是每条 `create` 都会多建一份 `LowcodeContractResolver`（连带一份
    // `lowcode_runtime_contract` 的进程级缓存）。
    //
    // 逐条写而不是 `for (const token of [...])`：数组会把五个类推断成一个联合，
    // 而 `get`/`getAll` 的泛型按 token 反推类型 —— 联合里第一个成员决定了 T，
    // 于是 `get(DeptReadService)` 被按 `MenuReadService` 检查，报
    // 「MenuReadService 缺 DeptReadService 的 treeRows」。
    expect(root.di.get(MenuReadService)).toBe(root.di.get(MenuReadService))
    expect(root.di.getAll(MenuReadService)).toHaveLength(1)
    expect(root.di.get(DeptReadService)).toBe(root.di.get(DeptReadService))
    expect(root.di.getAll(DeptReadService)).toHaveLength(1)
    expect(root.di.get(RoleReadService)).toBe(root.di.get(RoleReadService))
    expect(root.di.getAll(RoleReadService)).toHaveLength(1)
    expect(root.di.get(MenuWriteService)).toBe(root.di.get(MenuWriteService))
    expect(root.di.getAll(MenuWriteService)).toHaveLength(1)
    expect(root.di.get(MenuCatalogService)).toBe(root.di.get(MenuCatalogService))
    expect(root.di.getAll(MenuCatalogService)).toHaveLength(1)
    expect(root.di.get(RoleExcelService)).toBe(root.di.get(RoleExcelService))
    expect(root.di.getAll(RoleExcelService)).toHaveLength(1)
    expect(root.di.get(UserExcelService)).toBe(root.di.get(UserExcelService))
    expect(root.di.getAll(UserExcelService)).toHaveLength(1)
    // `UserReadService` / `UserWriteService` 也是 `@Single()`：用户页的读/写两半与
    // Excel 的导入共用同一份（Excel 那份**必须**是同一份 —— 它调
    // `write.validateImportRow`，那一句要和 `create` 用的是同一套判据）。
    expect(root.di.get(UserReadService)).toBe(root.di.get(UserReadService))
    expect(root.di.getAll(UserReadService)).toHaveLength(1)
    expect(root.di.get(UserWriteService)).toBe(root.di.get(UserWriteService))
    expect(root.di.getAll(UserWriteService)).toHaveLength(1)
  })

  test('注册服务登记在 RegistrationProvider 契约上：认证包解析到的就是它', async () => {
    /**
     * 这条断言守的是「`AuthController` 构造期 `getServiceOptional(RegistrationProvider)`
     * 能不能拿到实现」。`@Single(RegistrationProvider)` 少写一个参数、或者
     * `backend/controllers.ts` 漏了那条副作用 import，都会让容器里没有这个契约绑定 ——
     * 症状是 `/system/auth/register` 静默缺席（路由不报错，只是不存在）。
     */
    const { root } = await harness()
    const implementation = root.di.get(UserRegistrationService)
    expect(implementation).toBeInstanceOf(UserRegistrationService)
    // 契约别名必须指向**同一份单例**：两个独立实例会让「注册出来的用户」
    // 与「认证侧眼里的用户」各看一条连接。
    expect(root.di.get(RegistrationProvider)).toBe(implementation)
    expect(root.di.getAll(RegistrationProvider)).toHaveLength(1)
  })

  test('服务读的是容器绑定的那条连接：换绑定后单例不动，新容器看得到新库', async () => {
    const { root } = await harness()
    // 构造期先取一次：此时注入的是 `db`（空库）。
    const resolved = root.di.get(MenuReadService)
    expect(await resolved.findList({ name: null })).toEqual([])

    // 换一条**有数据**的连接。
    const other = await openTestDatabase(EMPTY_SCHEMA)
    opened.push(other)
    await other.db.connection().query(
      `INSERT INTO system_menu (create_time, id, name, type, sort)
       VALUES ('2026-01-01 00:00:00', 42, '换库之后', 2, 1)`,
    )
    root.di.bindInstance(GRM_DB, other.db)

    /**
     * 已解析的单例**不跟着换** —— 这是 Inversify `inSingletonScope()` 的语义，
     * 也是宿主「先 `bindInstance(GRM_DB, …)`、再 `get(...)`」的理由：
     * 装配顺序错了不会报错，只会让服务拿着上一条连接。
     *
     * 这里断言的是同一对象 + 同一份数据；「它到底拿着哪条连接」由下一条
     * **新容器**的断言证明（同一容器里重绑看不到效果，因为单例已固定）。
     */
    expect(root.di.get(MenuReadService)).toBe(resolved)
    expect(await resolved.findList({ name: null })).toEqual([])

    // 新容器绑新库：同样的 `@inject(GRM_DB)`，读到的是新库那一行。
    const fresh = new Context()
    await fresh.plugin(InversifyBackend)
    fresh.di.bindInstance(GRM_DB, other.db)
    expect((await fresh.di.get(MenuReadService).findList({ name: null }))
      .map((row) => row.name)).toEqual(['换库之后'])
    // 写侧也解析得出来（它 `@inject(MenuReadService)`，而那一份是新容器里的）。
    expect(fresh.di.get(MenuWriteService)).toBeInstanceOf(MenuWriteService)
  })

  test('目录同步的锁来自容器：绑一把永远占用的锁之后同步立刻被拒', async () => {
    /**
     * 「永远占用」的锁：与真实实现同形，但恒返回 `null`。
     *
     * 用它而不是「换一把空闲锁再断言成功」：后者在服务内部写死
     * `new InProcessMenuCatalogLock()` 时**也**会通过（那把新锁同样空闲），
     * 是个假的判据。返回 `null` 时只有真从容器取锁的实现才会走到
     * 「菜单目录正在同步，请重试」。
     */
    const alwaysBusy = {
      async tryExecute<T>(_key: string, _block: () => Promise<T>): Promise<T | null> {
        return null
      },
    }
    /**
     * 为什么是**新容器**、且**先绑忙锁再绑 `GRM_DB`**：
     * 桥接会在每次 `bindInstance` 之后把已满足依赖的注解 provider 投影成 Cordis 服务
     * （见 `publishDecoratedProviders`），`@Single()` 的 `MenuCatalogService` 在
     * **依赖齐备那一刻**就被构造并缓存。锁现在由 `@Single(MENU_CATALOG_LOCK)` 注册，
     * 所以「先 `GRM_DB`、后换忙锁」会让真锁先被注入、又被单例冻住 —— 那样这条用例
     * 测的是绑定顺序，不是「服务从容器取锁」。先绑忙锁时 `DatabaseMenuCatalogLock`
     * 依赖还没齐、不会实例化；`GRM_DB` 绑上之后 `MenuCatalogService` 拿到的就是忙锁。
     * 判据与原来一样硬：实现内部若写死 `new InProcessMenuCatalogLock()`，
     * `synchronize()` 会成功返回，这条立刻红。
     */
    const handle = await openTestDatabase(EMPTY_SCHEMA)
    opened.push(handle)
    const root = new Context()
    await root.plugin(InversifyBackend)
    root.di.bindInstance(MENU_CATALOG_LOCK, alwaysBusy)
    root.di.bindInstance(GRM_DB, handle.db)
    const catalog = root.di.get(MenuCatalogService)

    let caught: unknown
    try {
      await catalog.synchronize({ schemaVersion: 1, application: 'admin', packages: [], menus: [] })
    } catch (error) {
      caught = error
    }
    expect((caught as Error | undefined)?.message).toBe('菜单目录正在同步，请重试')
  })

  test('可选构造参数都标了 unmanaged：容器不为它们要求注入元数据', async () => {
    const { root } = await harness()
    // `MenuWriteService` / `DeptWriteService` 的第三参是可选契约表。TS 的可选参数
    // 仍计入 `constructor.length`，不标 `@unmanaged()` 时 Inversify 要求三位都有
    // 注入元数据 —— 缺一位就在桥接构造期抛 `Found unexpected missing metadata`，
    // 整个宿主起不来。所以「能 get 到」本身即判据。
    expect(root.di.get(MenuWriteService)).toBeInstanceOf(MenuWriteService)
    expect(root.di.get(DeptWriteService)).toBeInstanceOf(DeptWriteService)
  })
})
