import { platformError } from '@zjarlin/platform-http/shared'
import type {
  AreaApi,
  AreaBreadcrumb,
  AreaChangeParentCommand,
  AreaDbConnection,
  AreaMoveCommand,
  AreaNode,
} from './contract.ts'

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
 * 用**元数据名**而不是 import 那个 `EntitySchema` 常量：本包的后端要能独立编译
 * （`system-area` 不依赖 `entity-model`，只依赖 `platform-db` 的形状），
 * 而实体注册是宿主的责任 —— 宿主 `db.registerEntities('entity-model', SYSTEM_ENTITIES)`。
 * 名字打错会在第一次查询时报 `No metadata for "X"`，这是可诊断的失败。
 */
const AREA_ENTITY = 'Area'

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
 *    `name / parent_id / id / type`。实测（182 `water-treatment` JVM 容器，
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
export class AreaService implements AreaApi {
  constructor(private readonly db: AreaDbConnection) {}

  async tree(keyword?: string | null): Promise<readonly AreaNode[]> {
    const rows = await this.findAll()
    return buildAreaTree(rows, keyword ?? null)
  }

  async nameByIp(ip: string): Promise<string | null> {
    const id = areaIdOf(ip, 'ip')
    const manager = this.db.manager()
    const row = await manager.getRepository(AREA_ENTITY).findOne({
      select: ['name'],
      where: { id },
    })
    // `name` 可空：Kotlin 的 `findById(...)?.name` 在行存在但名字为 NULL 时给 `null`，
    // 与「行不存在」同样是 `null`。两者都映射成协议里的 `data: null`。
    return row === null ? null : (row.name as string | null)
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
      await session.manager().getRepository(AREA_ENTITY).update(
        { id: nodeId },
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
    const manager = this.db.manager()
    const rows = await manager.getRepository(AREA_ENTITY).find({
      select: ['id', 'name', 'type', 'parentId'],
      order: { id: 'ASC' },
    })
    return rows.map((row) => rowToNode(row as unknown as AreaRow))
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
  const zeroIsParentless = !ids.has('0')
  const childrenByParent = new Map<string, AreaNode[]>()
  for (const area of areas) {
    if (area.parentId === null) continue
    const siblings = childrenByParent.get(area.parentId) ?? []
    siblings.push(area)
    childrenByParent.set(area.parentId, siblings)
  }
  const needle = keyword === null || keyword.length === 0 ? null : keyword.toLowerCase()
  const buildNode = (area: AreaNode): AreaNode | null => {
    const children = (childrenByParent.get(area.id) ?? [])
      .map(buildNode)
      .filter((child): child is AreaNode => child !== null)
    const matches = needle === null || area.name.toLowerCase().includes(needle)
    if (!matches && children.length === 0) {
      return null
    }
    return { ...area, leafFlag: children.length === 0, children }
  }
  return areas
    .filter((area) => area.parentId === null
      || (zeroIsParentless && area.parentId === '0')
      || !ids.has(area.parentId))
    .map(buildNode)
    .filter((node): node is AreaNode => node !== null)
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
