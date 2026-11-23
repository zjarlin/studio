import { affectedOf, bindId, repoOf } from '@zjarlin/entity-model/backend'
import { listToTree, treeMap } from '@zjarlin/tree-kit/shared'
import type { DbConnection } from '@zjarlin/platform-db/backend'
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm'
import type {
  AuthProfileUpdate,
  AuthRepository,
  AuthUser,
  MenuNode,
} from './types.ts'

const ADMIN_USER_TYPE = 2
const ENABLED_STATUS = 1
const MENU_TYPE_BUTTON = 3
const SUPER_ADMIN_ROLE = 'super_admin'

/**
 * 实体元数据名（`@zjarlin/entity-model` 的 `EntitySchema.name`）。
 *
 * 用元数据名而不是 import 那个 `EntitySchema` 常量：本文件只需要「名字 + 属性」，
 * 而实体注册是宿主 `createApp()` 的责任（`options.db.setEntities([...SYSTEM_ENTITIES])`）。
 * 名字打错会在第一次查询时报 `No metadata for "X"` —— 这是可诊断的失败，
 * 比手写 SQL 里拼错列名（静默返回 `undefined`）好得多。
 */
const USER_ENTITY = 'SystemUser'
const USER_ALIAS = 'u'
const ROLE_ENTITY = 'SystemRole'
const ROLE_ALIAS = 'r'
const POST_ENTITY = 'Post'
const POST_ALIAS = 'p'
const MENU_ENTITY = 'SystemMenu'
const MENU_ALIAS = 'm'
const DEPT_ENTITY = 'SystemDept'
const DEPT_ALIAS = 'd'
const USER_ROLE_ENTITY = 'SystemUserRole'
const USER_ROLE_ALIAS = 'ur'
const USER_DEPT_ENTITY = 'SystemUserDept'
const USER_DEPT_ALIAS = 'ud'
const USER_POST_ENTITY = 'SystemUserPost'
const USER_POST_ALIAS = 'up'
const MAPPING_ENTITY = 'RoleMenuMapping'
const MAPPING_ALIAS = 'rm'

interface UserRow {
  readonly id: number | string
  readonly username: string
  readonly password: string | null
  readonly nickname: string | null
  readonly email: string | null
  readonly mobile: string | null
  readonly avatar: string | null
  readonly sex: string | number | null
  readonly create_time: string | number | Date | null
  readonly tenant_id: number | string | null
  readonly user_type?: number | string | null
  readonly status: number | string
}

interface RoleRow {
  readonly id: number | string
  readonly code: string
  readonly name: string | null
}

interface PostRow {
  readonly id: number | string
  readonly name: string | null
  readonly code: string | null
}

interface MenuRow {
  readonly id: number | string
  readonly parent_id: number | string | null
  readonly name: string
  readonly path: string | null
  readonly component: string | null
  readonly component_name: string | null
  readonly icon: string | null
  readonly visible: boolean | number | string | null
  readonly keep_alive: boolean | number | string | null
  readonly always_show: boolean | number | string | null
  readonly type: number | string
  readonly status: number | string
  readonly sort: number | string
  readonly permission: string | null
}

interface MenuSet {
  readonly routes: readonly MenuNode[]
  readonly permissions: readonly string[]
}

interface DepartmentRow {
  readonly id: number | string
  readonly name: string | null
}

/**
 * 生产认证仓储：读取历史用户/角色/菜单表，保持两种方言同一套参数化 SQL。
 *
 * 由 `AuthenticationServiceImpl` 注入；Service 不直接摸表，也不感知方言差异。
 */
export class DatabaseAuthRepository implements AuthRepository {
  constructor(
    private readonly db: DbConnection,
    /** 用户没有 `tenant_id` 时的回落值（Kotlin `DEFAULT_TENANT_ID` 同一来源）。 */
    private readonly defaultTenantId: number,
  ) {}

  async findByUsername(username: string): Promise<AuthUser | null> {
    const row = await this.userRow((qb) => qb
      .where(`${USER_ALIAS}.username = :username`, { username }))
    return row === undefined ? null : this.hydrate(row)
  }

  async findById(userId: number): Promise<AuthUser | null> {
    // 编号以**字符串**绑定：`user_id` 是 `bigint`，传 JS `number` 在 sql.js 上会先舍入；
    // 而 `userId` 是从协议层来的（`String(...)` 之后 `Number()` 回来的 19 位整数），
    // 只要不在中间再走一次 number 就还是精确的。
    const row = await this.userRow((qb) => qb
      .where(`${USER_ALIAS}.id = :userId`, { userId: bindId(userId) ?? String(userId) }))
    return row === undefined ? null : this.hydrate(row)
  }

  /**
   * 一行登录用户。
   *
   * 投影写成**属性名 + 原始列名别名**：`AuthUser` 的组装按列名键（`row.create_time`），
   * 那是 `hydrate()` 的唯一事实源；`select([])` 起手让 `addSelect` 的别名原样成为键
   * （不加时键会变成 `u_id`）。`user_type` 不查库：Kotlin 的登录用户恒为
   * `ADMIN_USER_TYPE`，那一列在库里是 `user_type`，但取它的值只会读到历史脏数据。
   */
  private async userRow(
    where: (qb: SelectQueryBuilder<ObjectLiteral>) => SelectQueryBuilder<ObjectLiteral>,
  ): Promise<UserRow | undefined> {
    const rows = await where(
      repoOf(this.db.manager(), USER_ENTITY)
        .createQueryBuilder(USER_ALIAS)
        .select([]),
    )
      
      .addSelect(`${USER_ALIAS}.id`, 'id')
      .addSelect(`${USER_ALIAS}.username`, 'username')
      .addSelect(`${USER_ALIAS}.password`, 'password')
      .addSelect(`${USER_ALIAS}.nickname`, 'nickname')
      .addSelect(`${USER_ALIAS}.email`, 'email')
      .addSelect(`${USER_ALIAS}.mobile`, 'mobile')
      .addSelect(`${USER_ALIAS}.avatar`, 'avatar')
      .addSelect(`${USER_ALIAS}.sex`, 'sex')
      .addSelect(`${USER_ALIAS}.createTime`, 'create_time')
      .addSelect(`${USER_ALIAS}.tenantId`, 'tenant_id')
      .addSelect(`${USER_ALIAS}.status`, 'status')
      .limit(1)
      .getRawMany<UserRow>()
    return rows[0]
  }

  private async hydrate(row: UserRow): Promise<AuthUser> {
    const userId = requiredInteger(row.id, '用户编号')
    const roles = await this.rolesOf(userId)
    const roleCodes = roles.map((role) => role.code)
    const menuSet = await this.menusOf(userId, roleCodes)
    const departments = await this.departmentsOf(userId)
    const posts = await this.postsOf(userId)
    const nickname = row.nickname?.trim()
    const email = row.email?.trim()
    const mobile = row.mobile?.trim()
    const avatar = row.avatar?.trim()
    return {
      userId,
      username: row.username,
      password: row.password ?? '',
      ...(nickname === undefined || nickname.length === 0 ? {} : { nickname }),
      ...(email === undefined || email.length === 0 ? {} : { email }),
      ...(mobile === undefined || mobile.length === 0 ? {} : { mobile }),
      ...(avatar === undefined || avatar.length === 0 ? {} : { avatar }),
      // `sex` 在库里是 TEXT，个人中心按 0/1/2 单选；非法历史值回落到「未设置」，
      // 不要在读取路径抛错 —— 否则一条脏数据会让该用户完全登录不了。
      sex: sexOf(row.sex),
      // PostgreSQL 的 TIMESTAMP 与 sql.js 的 TEXT 两种形状都要原样透给前端，
      // 由协议层决定怎么显示；这里只把 `Date` 收敛成 epoch 毫秒。
      ...(row.create_time === null ? {} : { createTime: timestampOf(row.create_time) }),
      depts: departments.map((department) => department.name ?? ''),
      deptIds: departments.map((department) => String(department.id)),
      tenantId: optionalInteger(row.tenant_id) ?? this.defaultTenantId,
      userType: ADMIN_USER_TYPE,
      status: requiredInteger(row.status, '用户状态'),
      roles: roleCodes,
      profileRoles: roles.map((role) => ({ id: requiredInteger(role.id, '角色编号'), name: role.name ?? '', code: role.code })),
      posts: posts.map((post) => ({
        id: requiredInteger(post.id, '岗位编号'),
        name: post.name ?? '',
        ...(post.code === null ? {} : { code: post.code }),
      })),
      permissions: menuSet.permissions,
      menus: menuSet.routes,
    }
  }

  /**
   * 岗位来自关联表；没有岗位时返回空数组而不是 `null`，前端直接渲染。
   *
   * `innerJoin` 的第二/三个参数写「**关联实体 + 别名**」而不是表名：TypeORM 会用
   * 实体元数据把 `postId` 翻成 `post_id`，写表名那条路径不做属性名翻译。
   * `ORDER BY p.sort, p.id` 必须带别名 —— 两个投影里都有 `id`/`sort`（`p` 与 `up`），
   * 裸列名在两种方言上都会解析到输出别名，SQLite 允许、PostgreSQL 只允许输出列名，
   * 于是同一条语句在两边给出不同顺序（或直接 42703）。
   */
  private async postsOf(userId: number): Promise<PostRow[]> {
    return repoOf(this.db.manager(), POST_ENTITY)
      .createQueryBuilder(POST_ALIAS)
      .select([])
      
      .addSelect(`${POST_ALIAS}.id`, 'id')
      .addSelect(`${POST_ALIAS}.name`, 'name')
      .addSelect(`${POST_ALIAS}.code`, 'code')
      .innerJoin(USER_POST_ENTITY, USER_POST_ALIAS, `${USER_POST_ALIAS}.postId = ${POST_ALIAS}.id`)
      .where(`${USER_POST_ALIAS}.userId = :userId`, { userId: bindId(userId) ?? String(userId) })
      .orderBy(`${POST_ALIAS}.sort`, 'ASC')
      .addOrderBy(`${POST_ALIAS}.id`, 'ASC')
      .getRawMany<PostRow>()
  }

  /**
   * 本人资料更新。
   *
   * 只写允许自助修改的列，且**不带租户条件**：`userId` 由调用方从已验签的令牌里
   * 取出（`principal.userId`），不是从请求体读的，所以按主键定位不会跨租户。
   * 少写这一句会在切换租户后改不动自己的资料 —— Kotlin 的 `findProfile` 注释
   * 记的正是这个坑。
   *
   * 空串与 `NULL` 都表示「清空该字段」：`system_users` 这些列本来就允许为空，
   * 个人中心把可选项删干净时必须真的写回空，而不是保留旧值。
   */
  async updateProfile(userId: number, input: AuthProfileUpdate): Promise<boolean> {
    // `repo.update(criteria, patch)` 生成 `UPDATE … SET <只有这些列>`：这正是
    // 「只写允许自助修改的列」要的形状。不用 `save()` —— 那是整行覆盖，缺的列会写 NULL。
    //
    // `update_time` 显式给 `nowText()` 而不是 `CURRENT_TIMESTAMP`：两种方言都对
    // `CURRENT_TIMESTAMP` 有支持，但 `pg` 会交回一个带时区的 `Date`，而本仓所有时间列
    // 都是「不带时区的墙钟文本」。用同一个 `nowText()` 让读回来与写进去逐字相同。
    const updated = await repoOf(this.db.manager(), USER_ENTITY).update(
      { id: bindId(userId) ?? String(userId) },
      {
        nickname: nullableText(input.nickname),
        email: nullableText(input.email),
        mobile: nullableText(input.mobile),
        // 0 表示「未设置」，与 Kotlin 的 `sex?.trim()?.takeIf(String::isNotEmpty)` 同义：
        // 写 null 而不是字符串 '0'，前端读回来仍是「未设置」。
        sex: input.sex === 0 ? null : String(input.sex),
        avatar: nullableText(input.avatar),
        updateTime: nowText(),
      },
    )
    return affectedOf(updated) > 0
  }

  /**
   * 本人密码更新。
   *
   * 调用方已经把新旧密码校验过并把新密码摘要算好（见 `AuthenticationServiceImpl`），
   * 这里只落库：存储层不重复做密码策略，否则两处规则会漂移。
   */
  async updatePassword(userId: number, passwordHash: string): Promise<boolean> {
    const updated = await repoOf(this.db.manager(), USER_ENTITY).update(
      { id: bindId(userId) ?? String(userId) },
      { password: passwordHash, updateTime: nowText() },
    )
    return affectedOf(updated) > 0
  }

  private async rolesOf(userId: number): Promise<RoleRow[]> {
    return repoOf(this.db.manager(), ROLE_ENTITY)
      .createQueryBuilder(ROLE_ALIAS)
      .select([])
      
      .addSelect(`${ROLE_ALIAS}.id`, 'id')
      .addSelect(`${ROLE_ALIAS}.code`, 'code')
      .addSelect(`${ROLE_ALIAS}.name`, 'name')
      .innerJoin(USER_ROLE_ENTITY, USER_ROLE_ALIAS, `${USER_ROLE_ALIAS}.roleId = ${ROLE_ALIAS}.id`)
      .where(`${USER_ROLE_ALIAS}.userId = :userId`, { userId: bindId(userId) ?? String(userId) })
      .orderBy(`${ROLE_ALIAS}.sort`, 'ASC')
      .addOrderBy(`${ROLE_ALIAS}.id`, 'ASC')
      .getRawMany<RoleRow>()
  }

  private async departmentsOf(userId: number): Promise<DepartmentRow[]> {
    return repoOf(this.db.manager(), DEPT_ENTITY)
      .createQueryBuilder(DEPT_ALIAS)
      .select([])
      
      .addSelect(`${DEPT_ALIAS}.id`, 'id')
      .addSelect(`${DEPT_ALIAS}.name`, 'name')
      .innerJoin(USER_DEPT_ENTITY, USER_DEPT_ALIAS, `${USER_DEPT_ALIAS}.deptId = ${DEPT_ALIAS}.id`)
      .where(`${USER_DEPT_ALIAS}.userId = :userId`, { userId: bindId(userId) ?? String(userId) })
      .orderBy(`${DEPT_ALIAS}.sort`, 'ASC')
      .addOrderBy(`${DEPT_ALIAS}.id`, 'ASC')
      .getRawMany<DepartmentRow>()
  }

  /**
   * 登录后的菜单树 + 权限码。
   *
   * 三件事必须分清楚，它们各自有独立的语义（`buildAuthorizedMenuTree` 只做纯逻辑）：
   *
   * | 输出 | 来源 |
   * | --- | --- |
   * | `routes` 的候选行 | **全部**菜单（不加 status 条件！） |
   * | `routes` 的可见性 | `allowedIds` + 自身与全部祖先 `status = 1` |
   * | `permissions` | 只有**已授权**且 `status = 1` 的行（`assignedRows`） |
   *
   * 为什么 `routes` 的候选要读全表：`hasEnabledAncestors()` 要爬上祖先链判断
   * 「祖先是不是停用了」。只读 `status = 1` 的行会让「自己启用、父级停用」的菜单
   * 因为找不到父级而被当成根节点显示出来 —— 这正是 Kotlin 那条过滤要防的。
   *
   * 超管的 `allowedIds` 是**全表 id**，普通用户是「角色 → 菜单」映射的并集；
   * 两个分支的差集在 `permissions` 上也不同（超管是全部启用行的权限码）。
   */
  private async menusOf(userId: number, roles: readonly string[]): Promise<MenuSet> {
    const superAdmin = roles.includes(SUPER_ADMIN_ROLE)
    const allRoutes = await this.menuRows(null)
    const assignedRows = superAdmin
      ? await this.menuRows((qb) => qb.where(`${MENU_ALIAS}.status = :status`, {
        status: String(ENABLED_STATUS),
      }))
      : await this.menuRows((qb) => qb
        .where(`${MENU_ALIAS}.status = :status`, { status: String(ENABLED_STATUS) })
        .andWhere((sub) => {
          // 子查询而不是 `IN (:...ids)`：授权可能在几百条以上，把 id 全读进 JS
          // 再拼 `IN` 会遇到参数个数上限（PostgreSQL 65535），而且那一次往返
          // 只为回 id。子查询由数据库一侧处理。
          const inner = sub.subQuery()
            .select(`${MAPPING_ALIAS}.menuId`)
            .from(MAPPING_ENTITY, MAPPING_ALIAS)
            .innerJoin(USER_ROLE_ENTITY, USER_ROLE_ALIAS, `${USER_ROLE_ALIAS}.roleId = ${MAPPING_ALIAS}.roleId`)
            .where(`${USER_ROLE_ALIAS}.userId = :menuUserId`)
            .getQuery()
          return `${MENU_ALIAS}.id IN ${inner}`
        }, { menuUserId: bindId(userId) ?? String(userId) }))
    const allowedIds = superAdmin
      ? new Set<string>(allRoutes.map((menuRow) => String(menuRow.id)))
      : new Set<string>(await this.assignedMenuIds(userId))
    return {
      routes: buildAuthorizedMenuTree(allRoutes, allowedIds),
      permissions: permissionsOf(assignedRows),
    }
  }

  /** 普通用户的授权菜单编号（**不去状态过滤**：那是 `routes` 那一层的事）。 */
  private async assignedMenuIds(userId: number): Promise<string[]> {
    const rows = await repoOf(this.db.manager(), MAPPING_ENTITY)
      .createQueryBuilder(MAPPING_ALIAS)
      .select([])
      .addSelect(`DISTINCT ${MAPPING_ALIAS}.menuId`, 'menu_id')
      .innerJoin(USER_ROLE_ENTITY, USER_ROLE_ALIAS, `${USER_ROLE_ALIAS}.roleId = ${MAPPING_ALIAS}.roleId`)
      .where(`${USER_ROLE_ALIAS}.userId = :userId`, { userId: bindId(userId) ?? String(userId) })
      .getRawMany<{ menu_id: unknown }>()
    return rows.map((row) => String(row.menu_id))
  }

  /**
   * 菜单行（`MenuRow` 的列集合）。
   *
   * `ORDER BY m.sort, m.id` 带别名：投影里也有 `sort` / `id`，裸列名在 PostgreSQL 上
   * 会被解析成输出列（这里恰好同值），但一旦有人给某一列加了 `CAST(... AS TEXT)`，
   * 两种方言就会给出不同顺序 —— 部门 / 角色 / 菜单三处读侧踩过同一个坑。
   */
  private menuRows(
    where: ((qb: SelectQueryBuilder<ObjectLiteral>) => SelectQueryBuilder<ObjectLiteral>) | null,
  ): Promise<MenuRow[]> {
    const qb = repoOf(this.db.manager(), MENU_ENTITY)
      .createQueryBuilder(MENU_ALIAS)
      .select([])
      
      .addSelect(`${MENU_ALIAS}.id`, 'id')
      .addSelect(`${MENU_ALIAS}.parentId`, 'parent_id')
      .addSelect(`${MENU_ALIAS}.name`, 'name')
      .addSelect(`${MENU_ALIAS}.path`, 'path')
      .addSelect(`${MENU_ALIAS}.component`, 'component')
      .addSelect(`${MENU_ALIAS}.componentName`, 'component_name')
      .addSelect(`${MENU_ALIAS}.icon`, 'icon')
      .addSelect(`${MENU_ALIAS}.visible`, 'visible')
      .addSelect(`${MENU_ALIAS}.keepAlive`, 'keep_alive')
      .addSelect(`${MENU_ALIAS}.alwaysShow`, 'always_show')
      .addSelect(`${MENU_ALIAS}.type`, 'type')
      .addSelect(`${MENU_ALIAS}.status`, 'status')
      .addSelect(`${MENU_ALIAS}.sort`, 'sort')
      .addSelect(`${MENU_ALIAS}.permission`, 'permission')
    const filtered = where === null ? qb : where(qb)
    return filtered
      .orderBy(`${MENU_ALIAS}.sort`, 'ASC')
      .addOrderBy(`${MENU_ALIAS}.id`, 'ASC')
      .getRawMany<MenuRow>()
  }
}

/** Kotlin 的鉴权树只返回路由菜单，并保留「自身与全部祖先已启用」这一条件。 */
function buildAuthorizedMenuTree(
  allRows: readonly MenuRow[],
  allowedIds: ReadonlySet<string>,
): MenuNode[] {
  const rows = allRows.filter((row) =>
    Number(row.type) !== MENU_TYPE_BUTTON
    && allowedIds.has(String(row.id))
    && hasEnabledAncestors(row, allRows)
  )
  return buildMenuTree(rows)
}

/**
 * 自身与全部祖先都启用才算可达。
 *
 * `parentId` 显式标注 `string`：它由 `current.parent_id` 推导，而 `current` 又在
 * 循环里被重新赋值 —— 不给局部变量写类型时 TS 会判成「引用了自己的初始化式」
 * 并退回 `any`（TS7022），于是整棵菜单树的判断在类型层静默失效。
 */
function hasEnabledAncestors(row: MenuRow, allRows: readonly MenuRow[]): boolean {
  const byId = new Map<string, MenuRow>(allRows.map((item) => [String(item.id), item]))
  const visited = new Set<string>()
  let current: MenuRow | undefined = row
  while (current !== undefined) {
    if (!visited.add(String(current.id)) || Number(current.status) !== ENABLED_STATUS) {
      return false
    }
    const parentId: string = current.parent_id === null ? '0' : String(current.parent_id)
    current = parentId === '0' ? undefined : byId.get(parentId)
  }
  return true
}

/**
 * 行 → 权限树。
 *
 * 建树与剪枝在 tree-kit，这一层只留三件协议事实：
 *
 * 1. `parent_id = 0`（以及 `null`）都是「挂到根」。tree-kit 不认这条业务约定，
 *    所以先归一成 `null` 再交给它。
 * 2. `parentId` 在响应里**始终是字符串 `'0'`**（旧管理端协议如此），因此建完树要贴回原值，
 *    不能让归一化用的 `null` 漏到线格式里。
 * 3. 叶子必须带 `children: []`，前端用 `children.length` 判层级。
 */
function buildMenuTree(rows: readonly MenuRow[]): MenuNode[] {
  const originalParentId = new Map<string, string>()
  const normalized = rows.map((row) => {
    const id = String(row.id)
    const parentId = row.parent_id === null ? '0' : String(row.parent_id)
    originalParentId.set(id, parentId)
    return { ...row, id, parent_id: parentId === '0' ? null : parentId, node: menuNodeOf(row) }
  })
  // 行里叫 `parent_id`（数据库列名），tree-kit 默认认 `parentId`：传字段映射。
  const tree = listToTree(normalized, { parentId: 'parent_id' })
  return treeMap(tree, {
    conversion: (row) => ({
      ...row.node,
      // `originalParentId` 是按上面同一批 `rows` 建的，每一行都有值；`?? '0'` 只为类型收口：
      // `parentId` 在线格式上必填（根的父就是字符串 `'0'`），`exactOptionalPropertyTypes`
      // 下不能把 `undefined` 显式写进可选属性，也不能让它漏给前端。
      parentId: originalParentId.get(String(row.id)) ?? '0',
      children: [] as MenuNode[]
    })
  })
}

function menuNodeOf(row: MenuRow): MenuNode {
  const parentId = row.parent_id === null ? '0' : String(row.parent_id)
  const path = declaredMenuPath(row.path)
  const component = optionalText(row.component)
  const componentName = optionalText(row.component_name)
  const icon = optionalText(row.icon)
  return {
    id: String(row.id),
    parentId,
    name: row.name,
    path,
    ...(component === undefined ? {} : { component }),
    ...(componentName === undefined ? {} : { componentName }),
    ...(icon === undefined ? {} : { icon }),
    visible: booleanOf(row.visible, true),
    keepAlive: booleanOf(row.keep_alive, true),
    alwaysShow: booleanOf(row.always_show, false),
    type: requiredInteger(row.type, '菜单类型'),
    status: requiredInteger(row.status, '菜单状态'),
    sort: requiredInteger(row.sort, '菜单排序'),
    children: [],
  }
}

function permissionsOf(rows: readonly MenuRow[]): string[] {
  const permissions = new Set<string>()
  for (const row of rows) {
    for (const value of row.permission?.split(/\r?\n/) ?? []) {
      const normalized = value.trim()
      if (normalized.length > 0) {
        permissions.add(normalized)
      }
    }
  }
  return [...permissions]
}

/**
 * 菜单行 → 协议里的 `path`。
 *
 * **只 trim，不补前导斜杠**：`system_menu.path` 有两种合法写法，区别承载语义 ——
 * 顶层菜单是绝对地址（`/home`），子级是**相对父级**的一段（`user` 之于 `/system`）。
 * 补斜杠会把 `user` 变成 `/user`，前端 `resolvePath(parentPath, path)` 见到绝对地址
 * 就不再拼父级，`/system/user` 直接退化成 `/user`。
 *
 * 实测证据（2026-11-22）：本机空库 + 真实菜单目录 215 条同步后，
 * `030-iot-overview` 的「物联网概览」在库里是 `path = 'home'`、父级 `/iot`，
 * 补斜杠后它在 `get-permission-info` 里变成 `/home`，与根级 `scada/home/index`
 * 的 `/home` 撞车，`ui/src/router.ts:150` 判「多个菜单使用同一路径，已停用该地址」，
 * 于是首页在两侧都不挂载。生产实例 `https://water-treatment.lyokm.cn` 的同名接口
 * 返回的是 `market` / `screen` / `symbols` 这类相对路径（父级 `/extensions`、`/scada`），
 * Kotlin 基准（`SystemAuthenticationServiceImpl.findRouteMenus` 直接返回实体字段）
 * 也没有这层改写 —— 补斜杠是 TS 侧自己长出来的偏差。
 */
function declaredMenuPath(value: string | null): string {
  return value?.trim() ?? ''
}

function optionalText(value: string | null): string | undefined {
  const normalized = value?.trim()
  return normalized === undefined || normalized.length === 0 ? undefined : normalized
}

function booleanOf(value: boolean | number | string | null, fallback: boolean): boolean {
  if (value === null) {
    return fallback
  }
  if (typeof value === 'boolean') {
    return value
  }
  return Number(value) !== 0
}

/** 性别存的是 0/1/2 的文本；历史脏值按「未设置」处理，不让它挡住登录。 */
function sexOf(value: string | number | null): number {
  if (value === null) {
    return 0
  }
  const parsed = Number(value)
  return parsed === 1 || parsed === 2 ? parsed : 0
}

/** 创建时间原样透传（TEXT 或毫秒数），只有 `Date` 需要收敛成毫秒。 */
function timestampOf(value: string | number | Date): string | number {
  return value instanceof Date ? value.getTime() : value
}

/** 空串与纯空白都写成 `NULL`：个人中心清空可选字段时必须真的清掉。 */
function nullableText(value: string): string | null {
  const trimmed = value.trim()
  return trimmed.length === 0 ? null : trimmed
}

function optionalInteger(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) {
    return null
  }
  const number = Number(value)
  if (!Number.isSafeInteger(number)) {
    throw new Error('数据库返回了非法整数')
  }
  return number
}

function requiredInteger(value: number | string, label: string): number {
  const parsed = optionalInteger(value)
  if (parsed === null) {
    throw new Error(`${label}缺失`)
  }
  return parsed
}

/**
 * `update_time` 的字面量：`yyyy-MM-dd HH:mm:ss` 的本地墙钟文本。
 *
 * 两种方言都接受这个形状（sql.js 存 TEXT、PostgreSQL 隐式转 `timestamp`），
 * 而且**不经过 `Date`** —— `pg` 会把 `Date` 按 UTC 序列化，东八区的机器上落库会差 8 小时，
 * 而那种偏差在只断言「有值」的用例里看不出来。
 */
function nowText(): string {
  const now = new Date()
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} `
    + `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
}
