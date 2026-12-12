import { dropUnreachable, filterTree, listToTree, treeMap } from '@zjarlin/tree-kit/shared'
import { inject, Single, type ServiceToken } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db, type OrmSession } from '@zjarlin/tgm-ext/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
// 行形状与命令形状是**模型**（与 Kotlin `generated/entity` + `generated/dto` 同职责）：
// Controller 与测试都从这里取，Service 只描述「怎么查、怎么写」。
import type {
    AreaBreadcrumb,
    AreaChangeParentCommand,
    AreaMoveCommand,
    AreaNode,
} from '../model/area-model.ts'

/**
 * 同一事务会话内的能力（`query` 与池上那次调用**同一会话**）。
 *
 * 放在 `service/` 而不是 `model/`：它描述「实现需要什么」，不是「数据长什么样」。
 * Kotlin 的同位置文件是 `AreaController.kt` 里的 `KSqlClient` 参数，而不是
 * `generated/entity/Area.kt`。
 */
export type AreaDbSession = OrmSession

/**
 * 本包需要的连接表面。
 *
 * ## 为什么这次是 ts-grm 的 `Db` 而不是 `platform-db` 的 `DbConnection`
 *
 * 本轮把后端 ORM 统一到 ts-grm（上游 `save` 尚未实现，写侧用 `tgm-ext` 的
 * `save` 垫着）。地区是最先迁的一个包，因为它只有三种库访问
 * （全量读、按主键读一列、按主键改一列），没有 `QueryBuilder`、没有关联子树 ——
 * 迁它能把「换 ORM 到底要改哪些形状」这件事问清楚，而不是一次性动 2000 行的写侧。
 *
 * `Pick` 五项而不是整体：`writes()` / `registerModels()` / `useDriver()` 不该出现在
 * 地区的实现里 —— 少了这几把刀，就没人会「顺手」在业务里再建一个模型或换一次驱动。
 */
export type AreaDbConnection = Pick<Db, 'reads' | 'view' | 'modelNamed' | 'writes' | 'transaction' | 'run'>

/**
 * 地区能力契约。
 *
 * 宿主、REST 适配器与用例只依赖这五个语义，不接触 SQL、方言或表名 —— 它们
 * 也正因此可以只用一个 stub 就把路由层测完（见 `tests/service.test.ts` 的
 * `stubArea`）。这是 Kotlin `AreaController` 直接吃 `KSqlClient` 的 TS 对应物：
 * 依赖被提到语义层，实现可以替换。
 */
export interface AreaApi {
    /** 整棵地区树；`keyword` 命中时保留祖先链。 */
    tree(keyword?: string | null): Promise<readonly AreaNode[]>
    /**
     * 按「IP」取地区名。
     *
     * 语义与 Kotlin `get("/get-by-ip")` 完全一致：把 `ip` 解析成整数后当作地区编号
     * `findById(id)`。名字叫 IP，实际是编号查名 —— 保留这个名字是为了不改前端契约。
     * 查不到返回 `null`（Kotlin 回 `NullBody` → 信封 `data: null`）。
     */
    nameByIp(ip: string): Promise<string | null>
    breadcrumb(nodeId: string): Promise<AreaBreadcrumb>
    changeParent(command: AreaChangeParentCommand): Promise<boolean>
    move(command: AreaMoveCommand): Promise<boolean>
}

/** `PUT /move` 允许的三种植入方式，逐字对齐 Kotlin `VALID_DROP_TYPES`。 */
const VALID_DROP_TYPES = new Set(['before', 'after', 'inner'])

const INTEGER_PATTERN = /^[+-]?\d+$/

/**
 * 地区编号是 PostgreSQL `integer`（32 位），不是雪花 `bigint`。
 *
 * 这条不是实现细节：表由 `V1000.151668242__model_jimmer_generated.sql` 建出
 * `"id" INTEGER NOT NULL`，种子里最大的是 `659011`。上限写成 `2^63-1` 会让越界值
 * 一路打到驱动上，PostgreSQL 回 `value out of range for type integer`，
 * 对甲方就是一个 500。
 */
const INT32_MIN = -2147483648
const INT32_MAX = 2147483647

/**
 * 实体元数据名（`@zjarlin/entity-model` 的 `Area`）。
 *
 * 用**模型名**而不是 import 那个实体常量：本包的后端要能独立编译
 * （`system-area` 不依赖 `entity-model`，只依赖 `tgm-ext` 的端口形状），
 * 而模型注册是宿主的责任 —— 宿主 `registerGrmModels()` 把
 * `SYSTEM_ENTITIES` 全量注册进来。取不到时 `db.modelNamed()` 抛错并列出已注册的
 * 清单（`tgm-ext/backend/index.ts` 的注释里有这条实测症状）。
 */
const AREA_ENTITY = 'Area'

/**
 * 本包读地区时用到的四个属性。
 *
 * 只声明这四列，不 `allScalarFields` 式全量读：`system_area` 建表时只有
 * `name / parent_id / id / type`（外加审计列），而实体声明里若将来补上别的列，
 * 全量读会静默多查一列 —— 那时缺陷才在真库上暴露。这条与 Kotlin 侧
 * `AREA_TREE_FETCHER` 的差异是**缺陷修复**，见类注释第 1 条。
 *
 * 视图由 `Db.view()` 从**描述符**推（`bigint` 自动 cast 成 text），所以这里
 * 不必知道哪个属性是编号 —— 那份知识只有装配层的表声明有。
 */
const AREA_PROPERTIES = ['id', 'name', 'type', 'parentId'] as const

/**
 * 全量读的上限。
 *
 * 地区表是**全量读**（建树需要整棵树），而 `findRange` 的 `limit` 是必填的 ——
 * 这里不能省成 `-1`：`limit` 会原样进 SQL 的 `LIMIT`，负数在 PostgreSQL 上是
 * `LIMIT must not be negative`，在 sql.js 上是语法错。
 *
 * 取 `2147483647`（int32 上限）而不是某个估算值：区划表在可预见的规模内远小于它，
 * 而写死一个「够用」的小数字（比如 10000）会在数据涨上去时静默截断 ——
 * 症状是「树少了几个省」，没有任何报错。
 */
const AREA_TREE_LIMIT = 2_147_483_647

/**
 * 实体属性名 → 本包的行形状。
 *
 * 走实体之后读回来的是**属性名**（`parentId`）而不是列名（`parent_id`），
 * 所以这一层映射必须存在 —— 但不要把它省掉改成直接用实体：`AreaNode`
 * 的 `id` / `parentId` 是**十进制字符串**（协议契约），而实体给的是 number。
 */
interface AreaRow {
    readonly id: number | string
    readonly name: string | null
    readonly type: number | string
    readonly parentId: number | string | null
}

/**
 * 地区树的读取与维护。
 *
 * 与 Kotlin `AreaController` 的差异都是**缺陷修复**，逐条有证据：
 *
 * 1. **只选真实存在的列。** Kotlin 的 `AREA_TREE_FETCHER` 是 `allScalarFields()`，
 *    于是 SQL 选 `create_time / update_time / updater / creator`，而
 *    `V1000.151668242__model_jimmer_generated.sql` 只建了
 *    `name / parent_id / id / type`。实测（182 当时的 JVM 容器，
 *    生产库 3662 行）`GET /admin-api/system/area/tree` 回
 *    `code 500`，`msg` 里是 `Cannot execute SQL statement: select tb_1_.ID,
 *    tb_1_.create_time, ...`。所以这里显式列名，不复制那条 SQL。
 * 2. **`get-by-ip` 的 `ip` 按 32 位整数校验。** Kotlin 的 `val ip: Long by
 *    call.queryParameters` 到 `findById(Area, ip)` 才炸；提前校验把 500 变成 400。
 * 3. **面包屑遇到缺失节点返回空链而不是抛错。** Kotlin 的 `buildAreaBreadcrumb`
 *    对不存在的 `nodeId` 返回空列表，`breadcrumbText` 是空串；这里保持一致。
 * 4. **`move` 的 `before/after` 在 TS 侧是「已接受但无排序位可写」。** Kotlin 也只做
 *    同级校验后直接 `respond(true)` —— 表里没有排序列，写不了顺序。语义保留、
 *    不新增列，等有排序列时再补。
 * 5. **`parent_id = 0` 在 `0` 号节点真实存在时按普通父级处理。** 种子数据里
 *    `id = 0` 是「全球」，国家都以它为父；Kotlin 又同时把 `parentId == 0L` 当
 *    「无父级」，于是 200 多个国家在顶层被重复列出。详见 `buildAreaTree` 的注释。
 */
/** 宿主只依赖此契约 token；类自身绑定仍保留给现有注入点。 */
export const AREA_SERVICE: ServiceToken<AreaService> =
  Symbol.for('zjarlin.system-area.service') as ServiceToken<AreaService>

@Single(AREA_SERVICE)
export class AreaService implements AreaApi {
    constructor(@inject(GRM_DB) private readonly db: AreaDbConnection) { }

    async tree(keyword?: string | null): Promise<readonly AreaNode[]> {
        const rows = await this.findAll()
        return buildAreaTree(rows, keyword ?? null)
    }

    async nameByIp(ip: string): Promise<string | null> {
        const id = areaIdOf(ip, 'ip')
        const row = await this.db.reads(this.db.view(AREA_ENTITY, ['name'])).first({ id })
        // `name` 可空：Kotlin 的 `findById(...)?.name` 在行存在但名字为 NULL 时给 `null`，
        // 与「行不存在」同样是 `null`。两者都映射成协议里的 `data: null`。
        return row === null ? null : ((row as { name?: string | null }).name ?? null)
    }

    async breadcrumb(nodeId: string): Promise<AreaBreadcrumb> {
        const id = areaIdOf(nodeId, 'nodeId')
        const nodes = buildAreaBreadcrumb(await this.findAll(), id)
        return {
            nodeId: String(id),
            nodes,
            // Kotlin `joinToString(" / ")`：空链得到空串，不是 `null`。
            breadcrumbText: nodes.map((node) => node.name).join(' / '),
        }
    }

    async changeParent(command: AreaChangeParentCommand): Promise<boolean> {
        const nodeId = areaIdOf(command.nodeId, 'nodeId')
        const parentId = command.parentId === null || command.parentId === undefined
            ? null
            : areaIdOf(command.parentId, 'parentId')
        const areas = await this.findAll()
        validateParentChange(areas, nodeId, parentId)
        await this.db.transaction(async (session) => {
            // `parentId === 0` 写成 NULL 是 Kotlin 的既有语义（`0` = 无父级），
            // 保留它 —— 树里有真实的 `id = 0`（全球）时 `buildAreaTree` 另行处理根判定。
            //
            // 写侧走 `tgm-ext` 的 `WriteExecutor`（`writes()`）：它从**模型元数据**反查
            // 表名 / 列名 / 主键，所以这里写的是属性名 `parentId`，落库是 `parent_id`，
            // 不需要第二处声明。`inTransaction(session)` 让语句落在当前事务的同一条连接上
            // —— 换成池上的 `writes()` 会另取一条连接，那样事务边界等于没起作用。
            await this.db.writes().inTransaction(session).update(
                this.db.modelNamed(AREA_ENTITY),
                nodeId,
                { parentId: parentId === null || parentId === 0 ? null : parentId },
            )
        })
        return true
    }

    async move(command: AreaMoveCommand): Promise<boolean> {
        if (!VALID_DROP_TYPES.has(command.dropType)) {
            throw platformError('validation', '请求参数 dropType 只能是 before、after 或 inner')
        }
        const areas = await this.findAll()
        const sourceId = areaIdOf(command.sourceId, 'sourceId')
        const targetId = areaIdOf(command.targetId, 'targetId')
        const source = areas.find((area) => area.id === String(sourceId))
        if (source === undefined) {
            throw platformError('validation', `树节点不存在: ${command.sourceId}`)
        }
        const target = areas.find((area) => area.id === String(targetId))
        if (target === undefined) {
            throw platformError('validation', `树节点不存在: ${command.targetId}`)
        }
        if (command.dropType === 'inner') {
            // 复用 changeParent：环校验、文案与事务只有一份实现。
            await this.changeParent({ nodeId: source.id, parentId: target.id })
            return true
        }
        if (source.parentId !== target.parentId) {
            throw platformError('validation', '拖拽排序仅支持同级节点')
        }
        // 同级 before/after：表里没有排序列，Kotlin 同样只校验后返回 true。
        return true
    }

    /**
     * 全量读取（`ORDER BY id ASC`）。
     *
     * 只 `select` 四列：`system_area` 建表时也只建了这四列，多选一个
     * `create_time` 就会在真库上 `no such column`（这条是 Kotlin 侧的既有缺陷，
     * 见类注释第 1 条）。用实体的 `select` 而不是 `SELECT *`：后者跟着**实体声明**
     * 走，将来谁给实体补一列，这里就静默多查一列 —— 那时缺陷才在真库上暴露。
     */
    private async findAll(): Promise<readonly AreaNode[]> {
        const rows = await this.db
            .reads(this.db.view(AREA_ENTITY, AREA_PROPERTIES))
            .range({ limit: AREA_TREE_LIMIT, order: [{ property: 'id', direction: 'asc' }] })
        return (rows as unknown as readonly AreaRow[]).map(rowToNode)
    }
}

/**
 * 建树，`keyword` 命中时保留祖先链。
 *
 * 与 Kotlin `buildAreaTree` 的一致项：
 * - 根 = `parent_id` 为空 / 指向不存在的节点；
 * - 根按 `id` 升序，子节点按查询顺序（`ORDER BY id ASC`）；
 * - `leafFlag = children.isEmpty()`；
 * - `keyword` 是 `contains(ignoreCase = true)`，且**祖先照留**——这是给地区选择器
 *   用的，滤掉祖先会让命中项挂不到树上。
 *
 * **唯一一处故意不同（缺陷修复，第 2 条见类注释）**：Kotlin 把 `parentId == 0L`
 * 也判成「根」，而种子 `V20250625_001__crud_base_system_area.sql` 里 `id = 0`
 * **就是**「全球」，每个国家都以 `0` 为父节点。两条规则同时成立时，每个国家会
 * 出现两次：一次挂在「全球」下，一次作为独立的根。`AreaTreeTest` 恰好也断言了
 * 这份重复（`listOf(0L, 1L, 2L)`），说明它不是数据巧合而是既有行为。
 *
 * 保留重复的后果在页面上是可见的：`frontend/views/system/area/index.vue` 用
 * `el-table-v2` + `expand-column-key="id"` 渲染这棵树，而该组件按 id **值**维护
 * 展开状态 —— 重复 id 让展开状态落到「哪一个」都不确定，且 3662 行数据会把
 * 200 多个国家在顶层再列一遍。
 *
 * 所以这里的规则是：只有当 `0` **不是**本表中的真实节点时，`parentId == '0'`
 * 才当作「根」的旧语义。表里有 `id = 0` 时，`0` 是普通父级，国家只出现一次。
 */
export function buildAreaTree(
    areas: readonly AreaNode[],
    keyword: string | null = null,
): readonly AreaNode[] {
    const ids = new Set(areas.map((area) => area.id))
    // `0` 本身是节点时，它就是真的父级；否则沿用 Kotlin 的「0 = 无父级」约定。
    // 这条归一必须先做：tree-kit 只按字段值严格配对，不认「'0' 等于无父级」这种业务约定。
    const zeroIsParentless = !ids.has('0')
    const normalized = areas.map((area) => (
        area.parentId !== null && zeroIsParentless && area.parentId === '0'
            ? { ...area, parentId: null }
            : area
    ))
    // 与菜单/部门同一条 Kotlin 约定：孤儿留下并升为根，环上的节点整组消失。
    const tree = listToTree(dropUnreachable(normalized))
    const needsTrim = keyword !== null && keyword.length !== 0
    const kept = needsTrim
        ? filterTree(tree, (area) => area.name.toLowerCase().includes(keyword.toLowerCase()))
        : tree
    // `leafFlag = children.isEmpty()` 且叶子必须带 `children: []` —— 这是本接口对外的
    // JSON 形状（与 `AreaTreeTest` 逐条对齐），由这一层补：tree-kit 刻意不写空数组，
    // 而 Kotlin 的 `withChildren` 一律写 `[]` 并把 `leafFlag` 算出来。
    return markAreaLeaf(treeMap(kept, { conversion: withAreaChildren }))
}

/**
 * 给一个节点补上 `children: []`（叶子也要有，Kotlin 线格式如此）。
 * `leafFlag` 不在这里算 —— 调用时子节点还没挂上，见 `markAreaLeaf`。
 */
function withAreaChildren(area: AreaNode): AreaNode {
    return { ...area, children: [] as AreaNode[] }
}

/**
 * 按「最终」子节点数回填 `leafFlag`。
 *
 * 必须是 `treeMap` 之后的一趟：`treeMap` 的 `conversion` 拿到的是**挂子节点之前**的节点，
 * 那时候数不出层数；只有当整棵子树都映射完，`children.length === 0` 才等于「真的没有子级」。
 * Kotlin 的 `withChildren` 是自底向上写的，天然有这一次；这里是它的等价物。
 */
function markAreaLeaf(nodes: readonly AreaNode[]): AreaNode[] {
    return nodes.map((node) => {
        const children = markAreaLeaf((node.children ?? []) as AreaNode[])
        return { ...node, leafFlag: children.length === 0, children }
    })
}

/** 从根到 `nodeId` 的链；节点不存在得到空数组。 */
export function buildAreaBreadcrumb(
    areas: readonly AreaNode[],
    nodeId: number | string,
): readonly AreaNode[] {
    const byId = new Map(areas.map((area) => [area.id, area]))
    const result: AreaNode[] = []
    const visited = new Set<string>()
    let current = byId.get(String(nodeId))
    while (current !== undefined && !visited.has(current.id)) {
        visited.add(current.id)
        result.push({ ...current, leafFlag: current.children.length === 0, children: [] })
        current = current.parentId === null ? undefined : byId.get(current.parentId)
    }
    return result.reverse()
}

/** 父级变更的合法性；文案与 Kotlin `validateParentChange` 逐字一致。 */
export function validateParentChange(
    areas: readonly AreaNode[],
    nodeId: number,
    parentId: number | null,
): void {
    const byId = new Map(areas.map((area) => [area.id, area]))
    if (!byId.has(String(nodeId))) {
        throw platformError('validation', `树节点不存在: ${nodeId}`)
    }
    if (parentId === null || parentId === 0) {
        return
    }
    if (nodeId === parentId) {
        throw platformError('validation', '不能设置自己为父节点')
    }
    let current = byId.get(String(parentId))
    if (current === undefined) {
        throw platformError('validation', `树节点不存在: ${parentId}`)
    }
    const visited = new Set<string>()
    while (!visited.has(current.id)) {
        visited.add(current.id)
        if (Number(current.id) === nodeId) {
            throw platformError('validation', '不能设置自己的子节点为父节点')
        }
        current = current.parentId === null ? undefined : byId.get(current.parentId)
        if (current === undefined) break
    }
}

function rowToNode(row: AreaRow): AreaNode {
    const id = String(requiredInteger(row.id, '地区编号'))
    const parentId = row.parentId === null || row.parentId === undefined
        ? null
        : String(requiredInteger(row.parentId, '上级地区编号'))
    return {
        id,
        name: row.name ?? '',
        type: requiredInteger(row.type, '地区类型'),
        parentId,
        leafFlag: true,
        children: [],
    }
}

function requiredInteger(value: number | string, label: string): number {
    const parsed = typeof value === 'number' ? value : Number(value)
    if (!Number.isSafeInteger(parsed)) {
        throw new Error(`${label}非法`)
    }
    return parsed
}

/**
 * 请求里的编号。
 *
 * 两个失败面必须分开报，否则前端无法区分「没填」和「填错了」：
 * 缺省是 `请求参数 <name> 不能为空`（Kotlin `MissingRequestParameterException`），
 * 非整数或越界是 `请求参数 <name> 格式错误`（`ParameterConversionException`）。
 * 这条文案在 `CommonResultResponseTest` 里被逐字钉住。
 */
export function areaIdOf(value: string | null | undefined, parameter: string): number {
    if (value === null || value === undefined || value.trim().length === 0) {
        throw platformError('validation', `请求参数 ${parameter} 不能为空`)
    }
    const text = value.trim()
    if (!INTEGER_PATTERN.test(text)) {
        throw platformError('validation', `请求参数 ${parameter} 格式错误`)
    }
    const parsed = Number(text)
    if (!Number.isSafeInteger(parsed) || parsed < INT32_MIN || parsed > INT32_MAX) {
        throw platformError('validation', `请求参数 ${parameter} 格式错误`)
    }
    return parsed
}
