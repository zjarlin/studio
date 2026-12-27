import { listToTree, treeMap } from '@zjarlin/tree-kit/shared'
import { inject, Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'
import {
    GRM_DB,
    type FieldFilter,
    type QueryOrder,
    type QueryPort,
} from '@zjarlin/tgm-ext/backend'
import { saveNamed } from '@zjarlin/tgm-ext/backend'
import { nowUtcText } from '@zjarlin/date-kit/shared'
import {
    boolOr,
    longText,
    safeIntegerOf,
    trimmedOrNull,
    trimmedTextOrUndefined,
} from '@zjarlin/scalar-kit/shared'
import { AUTH_DEFAULT_TENANT_ID, type SystemAuthDbConnection } from './connection.ts'
import type {
    AuthProfileUpdate,
    AuthRepository,
    AuthUser,
    MenuNode,
    ProfileDuplicates,
    ProfileScope,
} from './types.ts'

const ADMIN_USER_TYPE = 2
const MENU_TYPE_BUTTON = 3
const SUPER_ADMIN_ROLE = 'super_admin'

/**
 * 模型名（`tgm-ext` 的 `modelNamed()` 口径，不是表名）。
 *
 * 用**模型名**而不是 import 那几个实体常量：本包只依赖 `tgm-ext` 的端口
 * 形状，实体注册是宿主的责任（`registerGrmModels()` 从 `SYSTEM_ENTITIES` 建模型）。
 * 名字打错会在第一次查询时报 `tgm-ext: 没有名为 "X" 的模型` 并列出已注册清单 ——
 * 可诊断的失败，比手写 SQL 里拼错列名（静默返回 `undefined`）好得多。
 *
 * 其中四张是**复合主键**边表（`system_user_role` / `system_user_dept` /
 * `system_user_post` / `role_menu_mapping`），它们建不出 ts-grm 模型
 * （`model()` 只收一个 `idKey`），所以走按描述符的 `db.selects()`。
 */
const USER_MODEL = 'SystemUser'
const ROLE_MODEL = 'SystemRole'
const POST_MODEL = 'Post'
const MENU_MODEL = 'SystemMenu'
const DEPT_MODEL = 'SystemDept'
const USER_ROLE_MODEL = 'SystemUserRole'
const USER_DEPT_MODEL = 'SystemUserDept'
const USER_POST_MODEL = 'SystemUserPost'
const MENU_MAPPING_MODEL = 'RoleMenuMapping'

/**
 * 登录用户那一行（**模型属性名**，驼峰）。
 *
 * 时间列写成 `unknown`：sql.js 的 `TEXT` 原样回来，PostgreSQL 的 `timestamp` 会被
 * `pg` 解析成 `Date`。两种形状都要接住，由 `timestampOf` 收敛。
 *
 * `id` / `tenantId` 是 `bigint`：`db.queries()` 对描述符里声明成 `bigint` 的属性
 * 自动投影成 `cast(<列> as text)`（见 `tgm-ext/backend/text.ts`），所以这里拿到的是
 * 精确十进制字符串 —— 迁移前手写的 `CAST(... AS TEXT)` 投影连同理由一起删掉了。
 *
 * `userType` **不查库**：Kotlin 的登录用户恒为 `ADMIN_USER_TYPE`，那一列在库里是
 * `user_type`，但取它的值只会读到历史脏数据。
 */
interface UserRow {
    readonly id: unknown
    readonly username: string
    readonly password: string | null
    readonly nickname: string | null
    readonly email: string | null
    readonly mobile: string | null
    readonly avatar: string | null
    readonly sex: string | number | null
    readonly createTime: unknown
    readonly tenantId: unknown
    readonly status: unknown
}

interface RoleRow {
    readonly id: unknown
    readonly code: string
    readonly name: string | null
}

interface PostRow {
    readonly id: unknown
    readonly name: string | null
    readonly code: string | null
}

/**
 * 菜单行（模型属性名）。
 *
 * `parentId` 的属性名是 `parentId`、列名是 `parent_id`（由命名策略给）；迁移前这里
 * 按**列名**读（`row.parent_id`），换端口后必须一起改 —— 留着不改不会报错，
 * 会在两种方言上都静默取到 `undefined`，然后把整个 `parentId` 键吞掉，
 * 症状是「所有菜单都挂在根上」。
 */
interface MenuRow {
    readonly id: unknown
    readonly parentId: unknown
    readonly name: string
    readonly path: string | null
    readonly component: string | null
    readonly componentName: string | null
    readonly icon: string | null
    readonly visible: boolean | number | string | null
    readonly keepAlive: boolean | number | string | null
    readonly type: unknown
    readonly sort: unknown
    readonly permission: string | null
}

interface MenuSet {
    readonly routes: readonly MenuNode[]
    readonly permissions: readonly string[]
}

interface DepartmentRow {
    readonly id: unknown
    readonly name: string | null
}

/**
 * 登录用户行的投影属性。
 *
 * `id` 不手写 `CAST`：描述符把它声明成 `bigint`，`db.queries()` 自动投影成精确文本。
 */
const USER_PROPERTIES: readonly string[] = [
    'id', 'username', 'password', 'nickname', 'email', 'mobile', 'avatar', 'sex',
    'createTime', 'tenantId', 'status',
]

const ROLE_PROPERTIES: readonly string[] = ['id', 'code', 'name', 'sort']
const POST_PROPERTIES: readonly string[] = ['id', 'name', 'code', 'sort']
const DEPT_PROPERTIES: readonly string[] = ['id', 'name', 'sort']

/**
 * 菜单行的投影。**列集合与 `SystemMenu` 声明逐字相同**（13 列，`always_show` 已由
 * `20261217.100000` 删除），只是键从列名换成属性名。
 */
const MENU_PROPERTIES: readonly string[] = [
    'id', 'parentId', 'name', 'path', 'component', 'componentName', 'icon',
    'visible', 'keepAlive', 'type', 'sort', 'permission',
]

/**
 * 排序子句：角色 / 岗位 / 部门 / 菜单四处都是 `sort ASC, id ASC`。
 *
 * 写**属性名**而不是 `别名.列名`：迁移前每个调用点都要带别名（`p.sort`），因为
 * TypeORM 的 `getRawMany` 会把不带别名的裸列解析到**输出别名**上，而投影响应有
 * `sort` / `id`，于是两种方言给出不同顺序。端口走 `ExpressionOrder(table.sort, …)`，
 * 别名不参与解析，那个坑在结构上消失了。
 */
const ORDER_BY_SORT: readonly QueryOrder[] = [
    { property: 'sort', direction: 'asc' },
    { property: 'id', direction: 'asc' },
]

/**
 * 生产认证仓储：读历史用户 / 角色 / 菜单表，保持两种方言同一套判据。
 *
 * 由 `AuthenticationServiceImpl` 注入；Service 不直接摸表，也不感知方言差异。
 *
 * ## 库访问：`tgm-ext` 的读端口
 *
 * | 表 | 端口 | 为什么 |
 * | --- | --- | --- |
 * | `system_users` / `system_role` / `system_dept` / `system_post` / `system_menu` | `db.queries()` | 有模型，要判据 / 排序 |
 * | 四张复合主键边表 | `db.selects()` | 建不出模型（`model()` 只收一个 `idKey`） |
 *
 * 关联**不做 JOIN**：原来的 `innerJoin` 换端口之后没有 Join 入口，改成「先取 id 集合、
 * 再按 `oneOf` 查一次、最后按 id 顺序装配」。这一条不只是换不了 Join 的权宜 ——
 * 边表的行数恒小于目标表的行数（一个用户挂几个角色/岗位/部门），两次往返的第一次
 * 只回一列整数，比一次 JOIN 多回一份宽行更省。
 *
 * 顺序必须保住：迁到 `oneOf` 之后**数据库返回顺序不再等于原 JOIN 的 ORDER BY**
 * （`where … in (…)` 的行序是自由的）。所以目标行按 `sort, id` 排一次序，再按
 * 边表给出的 id 顺序重排 —— 否则「roles 的先后」会随查询计划变化。
 *
 * ## DI
 *
 * `@Single()` 以**类自身**为 token（与 Koin `@Single` 的默认行为一致），构造参数
 * 全部来自容器：`GRM_DB`（ts-grm 连接）与 `AUTH_DEFAULT_TENANT_ID`（缺租户时的
 * 回落值，宿主在装配处绑定）。宿主因此不再 `new DatabaseAuthRepository(options.db, …)`
 * —— 那个签名里的 `options.db` 是 `platform-db` 的 TypeORM 连接，与这里要的
 * `Db` 是两回事。
 */
/** 宿主只依赖此契约 token；类自身绑定仍保留给现有注入点。 */
export const AUTH_DATABASE_REPOSITORY: ServiceToken<DatabaseAuthRepository> =
  Symbol.for('zjarlin.system-auth.database-repository') as ServiceToken<DatabaseAuthRepository>

@Single(AUTH_DATABASE_REPOSITORY)
export class DatabaseAuthRepository implements AuthRepository {
    constructor(
        @inject(GRM_DB) private readonly db: SystemAuthDbConnection,
        /** 用户没有 `tenant_id` 时的回落值（Kotlin `DEFAULT_TENANT_ID` 同一来源）。 */
        @inject(AUTH_DEFAULT_TENANT_ID) private readonly defaultTenantId: string,
    ) { }

    async findByUsername(username: string): Promise<AuthUser | null> {
        const [row] = await this.userPort().list({
            filters: [{ kind: 'equals', property: 'username', value: username }],
        })
        return row === undefined ? null : this.hydrate(row)
    }

    /**
     * 按**手机号**找用户（`/system/auth/{sms-login,reset-password}` 与
     * `send-sms-code` 的「手机号不存在」判据）。
     *
     * Kotlin 对应 `AuthSmsServiceImpl.findByMobile()`：
     * `createQuery { where(table.mobile eq mobile); select(table.fetch(SMS_AUTH_USER_FETCHER)) }.execute().firstOrNull()`。
     *
     * 三条实测口径（`/root/wt-probe/sms/p7.py`）：
     *
     * - **`firstOrNull()` 且没有 `ORDER BY`**：库里同一个 `mobile` 有两行时（实测
     *   `13544445555` 挂了两条），回的是**先插入**的那一行。这里照抄「不排序 + 取第一行」
     *   —— 补一个 `ORDER BY id` 会让两端在同一份脏数据上给出不同的 `userId`。
     * - **大小写与空白都不参与**：Kotlin 侧是 `table.mobile eq mobile` 的**精确等值**，
     *   `mobile` 已在 `requiredMobile()` 里 trim 过，所以这里也不 trim 库里的列
     *   （`system_users.mobile` 有历史脏值 `'??'`，trim 不会让它更对）。
     * - 用户没有 `mobile`（NULL）时永远命中不了 —— 这与「查不到」是同一件事，
     *   两端都回「该手机号尚未注册」。
     */
    async findByMobile(mobile: string): Promise<AuthUser | null> {
        const [row] = await this.userPort().list({
            filters: [{ kind: 'equals', property: 'mobile', value: mobile }],
        })
        return row === undefined ? null : this.hydrate(row)
    }

    async findById(userId: number): Promise<AuthUser | null> {
        // 编号以**字符串**绑定：`system_users.id` 是 `bigint`，传 JS `number` 在 sql.js 上
        // 会先舍入；而 `userId` 是从协议层来的（`String(...)` 之后 `Number()` 回来的
        // 19 位整数）。绑定处不再做一次 `Number()` 往返，是本仓 `bindId` 的同一口径。
        const [row] = await this.userPort().list({
            filters: [{ kind: 'equals', property: 'id', value: String(userId) }],
        })
        return row === undefined ? null : this.hydrate(row)
    }

    private userPort(): QueryPort<UserRow> {
        return this.db.queries<UserRow>(USER_MODEL, USER_PROPERTIES)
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
            ...(row.createTime === null ? {} : { createTime: timestampOf(row.createTime) }),
            depts: departments.map((department) => department.name ?? ''),
            deptIds: departments.map((department) => String(department.id)),
            tenantId: longText(row.tenantId) ?? this.defaultTenantId,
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
     * 两步：`system_user_post` 取 `postId`（按描述符，无模型），再按 `oneOf` 取岗位行。
     * 第二步的 `orders` 是 `sort, id`，与迁移前 `ORDER BY p.sort, p.id` 逐字相同；
     * 但行序最终按**边表给出的 id 顺序**重排 —— 见文件头「顺序必须保住」。
     *
     * 边表给的是 `bigint` 投影（精确字符串），直接作为 `oneOf` 的值：渲染层绑的是
     * 字符串参数，PostgreSQL 按列类型推成 `bigint`、SQLite 按列亲和性转换，两边都精确。
     */
    private async postsOf(userId: number): Promise<PostRow[]> {
        const edges = await this.db
            .selects<{ readonly postId: unknown }>(USER_POST_MODEL, ['postId'])
            .where({ userId: String(userId) })
        const postIds = edges.map((edge) => String(edge.postId))
        if (postIds.length === 0) return []
        const rows = await this.db.queries<PostRow>(POST_MODEL, POST_PROPERTIES).list({
            filters: [{ kind: 'oneOf', property: 'id', value: postIds }],
            orders: ORDER_BY_SORT,
        })
        return sortByEdgeOrder(rows, postIds, (row) => String(row.id))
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
        // 五个键在 `AuthProfileUpdate` 里都是**必现**的（`string | null`，没有 `undefined`）：
        // JVM 这条端点是整行覆盖，请求体缺席的字段写 NULL。所以 `root: 'UPDATE'` 与
        // `root: 'UPSERT'` 在这里给出同一份 SET —— 选 `'UPDATE'` 只是因为语义是「改一行」，
        // **不要**把它读成「只写提交过的列」（那个区分在本类型里已经不存在了，见 types.ts）。
        //
        // `updateTime` 显式给 `nowUtcText()` 而不是 `CURRENT_TIMESTAMP`：两种方言都对
        // `CURRENT_TIMESTAMP` 有支持，但 `pg` 会交回一个带时区的 `Date`，而本仓所有时间列
        // 都是「不带时区的墙钟文本」。用同一个 `nowUtcText()` 让读回来与写进去逐字相同。
        const affected = await saveNamed(
            this.db,
            USER_MODEL,
            {
                id: String(userId),
                nickname: input.nickname,
                email: input.email,
                mobile: input.mobile,
                // 库里 `sex` 是 TEXT，请求体里的原样进库（`'abc'` / `'2.5'` 都行）；
                // 读侧 `sexOf()` 才是「只认 1/2、其余算未设置」那一层。
                sex: input.sex,
                avatar: input.avatar,
                updateTime: nowUtcText(),
            },
            { root: 'UPDATE' },
        )
        return affected.affected.$total > 0
    }

    /**
     * 个人资料写侧只要一个标量：这一行的 `tenant_id`。用户不存在得到 `null`。
     *
     * 投影只要两列（`id` + `tenantId`），**不**走 `hydrate()` —— 理由见
     * `AuthRepository.profileScopeOf` 的声明处（读模型的失败面太宽）。
     */
    async profileScopeOf(userId: number): Promise<ProfileScope | null> {
        const [row] = await this.db
            .queries<{ readonly id: unknown; readonly tenantId: unknown }>(
                USER_MODEL,
                ['id', 'tenantId'],
            )
            .range({
                filters: [{ kind: 'equals', property: 'id', value: String(userId) }],
                limit: 1,
            })
        if (row === undefined) return null
        return { tenantId: longText(row.tenantId) }
    }

    /**
     * 个人资料那两列的**同租户**唯一性（三条实测口径见 `AuthRepository` 的声明处）。
     *
     * 两列各查一次而不是一条 `or`：`or` 只能回答「有没有冲突」，回答不了「是哪一列」，
     * 而 `email` 与 `mobile` 的业务码不同（`1002003002` / `1002003001`）。
     *
     * `tenantId === null` 时**完全不加**租户条件 —— 那是 Kotlin `tenantId?.let { … }`
     * 的空值分支，不是「`tenant_id is null`」：实测 `admin` 行 `tenant_id` 为 NULL 时，
     * 撞 2001 的行与撞 2002 的行**都**报冲突。
     */
    async findProfileDuplicates(
        userId: number,
        tenantId: string | null,
        email: string | null,
        mobile: string | null,
    ): Promise<ProfileDuplicates> {
        const tenantFilters: FieldFilter[] = tenantId === null
            ? []
            : [{ kind: 'equals', property: 'tenantId', value: tenantId }]
        // 自己那一行不算冲突：实测把库里自己的手机号原样提交回去是 200。
        const selfFilter: FieldFilter = { kind: 'notEquals', property: 'id', value: String(userId) }
        const duplicates = async (property: 'email' | 'mobile', value: string | null) => {
            if (value === null) return false
            const hits = await this.userPort().range({
                filters: [
                    { kind: 'equals', property, value },
                    selfFilter,
                    ...tenantFilters,
                ],
                limit: 1,
            })
            return hits.length > 0
        }
        return {
            email: await duplicates('email', email),
            mobile: await duplicates('mobile', mobile),
        }
    }

    /**
     * 本人密码更新。
     *
     * 调用方已经把新旧密码校验过并把新密码摘要算好（见 `AuthenticationServiceImpl`），
     * 这里只落库：存储层不重复做密码策略，否则两处规则会漂移。
     */
    async updatePassword(userId: number, passwordHash: string): Promise<boolean> {
        const affected = await saveNamed(
            this.db,
            USER_MODEL,
            { id: String(userId), password: passwordHash, updateTime: nowUtcText() },
            { root: 'UPDATE' },
        )
        return affected.affected.$total > 0
    }

    private async rolesOf(userId: number): Promise<RoleRow[]> {
        const roleIds = await this.edgeTargets(USER_ROLE_MODEL, 'roleId', userId)
        if (roleIds.length === 0) return []
        const rows = await this.db.queries<RoleRow>(ROLE_MODEL, ROLE_PROPERTIES).list({
            filters: [{ kind: 'oneOf', property: 'id', value: roleIds }],
            orders: ORDER_BY_SORT,
        })
        return sortByEdgeOrder(rows, roleIds, (row) => String(row.id))
    }

    private async departmentsOf(userId: number): Promise<DepartmentRow[]> {
        const deptIds = await this.edgeTargets(USER_DEPT_MODEL, 'deptId', userId)
        if (deptIds.length === 0) return []
        const rows = await this.db.queries<DepartmentRow>(DEPT_MODEL, DEPT_PROPERTIES).list({
            filters: [{ kind: 'oneOf', property: 'id', value: deptIds }],
            orders: ORDER_BY_SORT,
        })
        return sortByEdgeOrder(rows, deptIds, (row) => String(row.id))
    }

    /**
     * 用户在某张复合主键边表上挂着的目标 id（**保序去重**）。
     *
     * 读 `where(userId)` 再用 `Set` 去重：边表的主键是 `(user_id, target_id)`，
     * 重复行不可能存在 —— 去重只是为了挡住「同一 batch 里给了两次」这种脏输入，
     * 不去重会让 `oneOf` 的 `in (…, …)` 出现重复参数（结果不错，但语句难以对拍）。
     */
    private async edgeTargets(model: string, property: string, userId: number): Promise<string[]> {
        const rows = await this.db
            .selects<Record<string, unknown>>(model, [property])
            .where({ userId: String(userId) })
        return [...new Set(rows.map((row) => String(row[property])))]
    }

    /**
     * 登录后的菜单树 + 权限码。
     *
     * 三件事必须分清楚，它们各自有独立的语义（`buildAuthorizedMenuTree` 只做纯逻辑）：
     *
     * | 输出 | 来源 |
     * | --- | --- |
     * | `routes` 的候选行 | **全部**菜单（不加可见性条件） |
     * | `routes` 的可见性 | `allowedIds` + 自身与全部祖先 `visible` 为真 |
     * | `permissions` | 已授权的全部行（不再有第二个状态位） |
     *
     * `system_menu.status` 已被迁移 `20261124.120000` 删除：`visible` 是唯一字段，
     * 语义是「这一页是菜单（`true`）还是详情页（`false`）」。两者都要能进 `routes` ——
     * 详情页（`visible = false`）只是不进侧栏，仍必须可直达、可授权。
     *
     * 为什么 `routes` 的候选要读全表：`hasVisibleAncestors()` 要爬上祖先链判断
     * 「祖先是不是详情页」。只读 `visible = true` 的行会让「自己是菜单、父级是详情页」
     * 的条目因为找不到父级而被当成根节点显示出来。
     *
     * 「这一页还存在吗」不在这里判断：由前端 `virtual:page-catalog` 的声明决定
     * （`router.ts` 按 `component` 装配，没有页面就装不出路由）。
     *
     * ## 授权集合的来源换了一处，语义不变
     *
     * 迁移前普通用户的 `assignedRows` 是**子查询**（`m.id IN (select rm.menu_id from
     * role_menu_mapping rm join system_user_role ur on … where ur.user_id = ?)`）。
     * 判据层表达不了子查询，但那个集合恰好就是 `allowedIds` 的来源
     * （`assignedMenuIds()` 读的是同一对表、同一个条件、同一个 `DISTINCT`），
     * 所以这里改成 `oneOf allowedIds`：
     *
     * - 少一次往返（迁移前这条子查询与 `assignedMenuIds()` 各查一遍同样的两表连接）；
     * - 值域是「该用户被授权的菜单数」，与 65535 个绑定参数的上限差着三个数量级
     *   （182 实测 `system_menu` 831 行、单角色最多 831 条映射）。
     *
     * 超管的 `assignedRows` 是**全部启用行**（与授权无关），所以那个分支不加 `oneOf`。
     */
    private async menusOf(userId: number, roles: readonly string[]): Promise<MenuSet> {
        const superAdmin = roles.includes(SUPER_ADMIN_ROLE)
        const allRoutes = await this.menuRows([])
        const allowedIds = superAdmin
            ? new Set<string>(allRoutes.map((menuRow) => String(menuRow.id)))
            : new Set<string>(await this.assignedMenuIds(userId))
        const assignedRows = superAdmin
            ? allRoutes
            : await this.menuRows([{ kind: 'oneOf', property: 'id', value: [...allowedIds] }])
        return {
            routes: buildAuthorizedMenuTree(allRoutes, allowedIds),
            permissions: permissionsOf(assignedRows),
        }
    }

    /** 普通用户的授权菜单编号（**不去状态过滤**：那是 `routes` 那一层的事）。 */
    private async assignedMenuIds(userId: number): Promise<string[]> {
        const roleIds = await this.edgeTargets(USER_ROLE_MODEL, 'roleId', userId)
        if (roleIds.length === 0) return []
        const edges = await this.db
            .selects<{ readonly menuId: unknown }>(MENU_MAPPING_MODEL, ['menuId'])
            .whereIn('roleId', roleIds)
        // 迁移前是 `SELECT DISTINCT rm.menu_id`：多角色共用同一个菜单时只回一条。
        return [...new Set(edges.map((edge) => String(edge.menuId)))]
    }

    /**
     * 菜单行（`MenuRow` 的属性集合），可选附加判据。
     *
     * 排序恒为 `sort ASC, id ASC`（迁移前带别名 `m.sort` / `m.id`，理由见
     * `ORDER_BY_SORT` 的注释）。
     */
    private menuRows(filters: readonly FieldFilter[]): Promise<MenuRow[]> {
        return this.db.queries<MenuRow>(MENU_MODEL, MENU_PROPERTIES).list({
            filters,
            orders: ORDER_BY_SORT,
        })
    }
}

/**
 * 按边表给出的顺序重排目标行。
 *
 * 为什么必须做：`where id in (…)` 的行序是**自由的**（两种方言都不保证），而迁移前
 * 每一条关联读都带 `ORDER BY target.sort, target.id`，`depts` / `deptIds` / `roles`
 * 的先后是协议的一部分（前端取 `deptIds[0]` 当主部门）。`ORDER BY` 保住的是
 * 「按 sort 排」，而「多个目标 sort 相同」时原来的顺序由 JOIN 的驱动顺序决定 ——
 * 边表顺序就是那个顺序的可复现版本（主键索引序）。
 *
 * 兜底：`sortByEdgeOrder` 里找不到的行追加在末尾（不丢行）。这只会发生在
 * 「同一事务里有新边、但目标行还没读到」这种不可能成立的时序上，但丢行比错序严重。
 */
function sortByEdgeOrder<Row>(
    rows: readonly Row[],
    order: readonly string[],
    keyOf: (row: Row) => string,
): Row[] {
    const position = new Map<string, number>()
    for (const [index, id] of order.entries()) {
        if (!position.has(id)) position.set(id, index)
    }
    return [...rows].sort((left, right) => {
        const a = position.get(keyOf(left)) ?? Number.MAX_SAFE_INTEGER
        const b = position.get(keyOf(right)) ?? Number.MAX_SAFE_INTEGER
        return a - b
    })
}

/** Kotlin 的鉴权树只返回路由菜单，并保留「自身与全部祖先已启用」这一条件。 */
function buildAuthorizedMenuTree(
    allRows: readonly MenuRow[],
    allowedIds: ReadonlySet<string>,
): MenuNode[] {
    const rows = allRows.filter((row) =>
        Number(row.type) !== MENU_TYPE_BUTTON
        && allowedIds.has(String(row.id))
        && hasVisibleAncestors(row, allRows)
    )
    return buildMenuTree(rows)
}

/**
 * 自身与全部祖先都是「菜单」（而不是详情页）才算侧栏可达。
 *
 * `visible` 是唯一判据：`true` 进侧栏，`false` 是详情页。详情页自己不进侧栏，
 * 挂在它下面的条目也不进 —— 否则会出现「点开父级是空的、子项却挂在侧栏根上」。
 *
 * `parentId` 显式标注 `string`：它由 `current.parentId` 推导，而 `current` 又在
 * 循环里被重新赋值 —— 不给局部变量写类型时 TS 会判成「引用了自己的初始化式」
 * 并退回 `any`（TS7022），于是整棵菜单树的判断在类型层静默失效。
 */
function hasVisibleAncestors(row: MenuRow, allRows: readonly MenuRow[]): boolean {
    const byId = new Map<string, MenuRow>(allRows.map((item) => [String(item.id), item]))
    const visited = new Set<string>()
    let current: MenuRow | undefined = row
    while (current !== undefined) {
        if (!visited.add(String(current.id)) || !booleanOf(current.visible, true)) {
            return false
        }
        const parentId: string = current.parentId === null ? '0' : String(current.parentId)
        current = parentId === '0' ? undefined : byId.get(parentId)
    }
    return true
}

/**
 * 行 → 权限树。
 *
 * 建树与剪枝在 tree-kit，这一层只留三件协议事实：
 *
 * 1. `parentId = 0`（以及 `null`）都是「挂到根」。tree-kit 不认这条业务约定，
 *    所以先归一成 `null` 再交给它。
 * 2. `parentId` 在响应里**始终是字符串 `'0'`**（旧管理端协议如此），因此建完树要贴回原值，
 *    不能让归一化用的 `null` 漏到线格式里。
 * 3. 叶子必须带 `children: []`，前端用 `children.length` 判层级。
 *
 * `listToTree` 的字段映射仍是 `{ parentId: 'parentId' }`（默认值）—— 迁移前这里要
 * 显式写 `{ parentId: 'parent_id' }`，因为那时的行形状是**列名**。换端口之后行形状
 * 是属性名，所以那一位不再需要；漏改的症状是「一棵树都没有（全部当根）」。
 */
function buildMenuTree(rows: readonly MenuRow[]): MenuNode[] {
    const originalParentId = new Map<string, string>()
    const normalized = rows.map((row) => {
        const id = String(row.id)
        const parentId = row.parentId === null ? '0' : String(row.parentId)
        originalParentId.set(id, parentId)
        return { ...row, id, parentId: parentId === '0' ? null : parentId, node: menuNodeOf(row) }
    })
    const tree = listToTree(normalized)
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
    const parentId = row.parentId === null ? '0' : String(row.parentId)
    const path = declaredMenuPath(row.path)
    const component = optionalText(row.component)
    const componentName = optionalText(row.componentName)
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
        keepAlive: booleanOf(row.keepAlive, true),
        type: requiredInteger(row.type, '菜单类型'),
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
 * 的 `/home` 撞车，`ui/src/host/routing/index.ts` 判「多个菜单使用同一路径，已停用该地址」，
 * 于是首页在两侧都不挂载。生产实例（`APP_PUBLIC_URL`）的同名接口
 * 返回的是 `market` / `screen` / `symbols` 这类相对路径（父级 `/extensions`、`/scada`），
 * Kotlin 基准（`SystemAuthenticationServiceImpl.findRouteMenus` 直接返回实体字段）
 * 也没有这层改写 —— 补斜杠是 TS 侧自己长出来的偏差。
 */
function declaredMenuPath(value: string | null): string {
    return value?.trim() ?? ''
}

/**
 * 这几个标量归一的实现都在 `@zjarlin/scalar-kit`，这里是**同名的薄别名**：
 * 本文件的调用点都带着领域措辞（「用户编号」「菜单排序」），别名让它们不必
 * 在两种命名之间来回翻。口径的取舍见该包文件头。
 */
const optionalText = trimmedTextOrUndefined
const nullableText = trimmedOrNull
const booleanOf = boolOr

/** 性别存的是 0/1/2 的文本；历史脏值按「未设置」处理，不让它挡住登录。 */
function sexOf(value: string | number | null): number {
    if (value === null) {
        return 0
    }
    const parsed = Number(value)
    return parsed === 1 || parsed === 2 ? parsed : 0
}

/** 创建时间原样透传（TEXT 或毫秒数），只有 `Date` 需要收敛成毫秒。 */
function timestampOf(value: unknown): string | number {
    return value instanceof Date ? value.getTime() : (value as string | number)
}

/**
 * 可空安全整数。**判据**来自 `@zjarlin/scalar-kit` 的 `safeIntegerOf`（非安全整数
 * 一律视为「读坏了」），但**文案是本域定的**：这条错误出现在登录与菜单读侧，
 * 写「数据库返回了非法整数」能让排查直接指向投影/方言，而不是让调用方去猜
 * 哪个字段。`nullableSafeInteger` 的文案是 `${label}非法`，拼出来会变成
 * 「数据库返回了非法整数非法」，所以这里保留一层薄包装。
 */
function optionalInteger(value: unknown): number | null {
    if (value === null || value === undefined) {
        return null
    }
    const parsed = safeIntegerOf(value)
    if (parsed === null) {
        throw new Error('数据库返回了非法整数')
    }
    return parsed
}

/**
 * 必填整数：走上面这个**严格**的 `optionalInteger`，不是 `scalar-kit` 的
 * `requiredInteger`。两者只差一处、但那一处是实质的：后者走 `intOf`，
 * 对 `1e20`、`1.5` 这种值会截断后放行，而编号与状态列一旦被这样「修好」，
 * 表现是「查不到刚写的那一行」，排查方向会先指向别处。
 */
function requiredInteger(value: unknown, label: string): number {
    const parsed = optionalInteger(value)
    if (parsed === null) {
        throw new Error(`${label}缺失`)
    }
    return parsed
}

/**
 * `updateTime` 的字面量：`yyyy-MM-dd HH:mm:ss` 的本地墙钟文本。
 *
 * 两种方言都接受这个形状（sql.js 存 TEXT、PostgreSQL 隐式转 `timestamp`），
 * 而且**不经过 `Date`** —— `pg` 会把 `Date` 按 UTC 序列化，东八区的机器上落库会差 8 小时，
 * 而那种偏差在只断言「有值」的用例里看不出来。
 */
