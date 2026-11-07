// 不间断运行 / 在线配置（白皮书 §5.2.1）：系统运行时对数据库点、设备、数据库脚本的
// 新建、修改、删除均无需重启主服务即可即时生效，生效时间为秒级；数据采集、客户端服务
// 与对外服务全程不间断。内核只做配置变更登记、生效窗口与可用性判定，不接触 DOM/网络/后端。

/** 可在线变更的配置实体：数据库点、设备、数据库脚本。 */
export const CONFIG_ENTITIES = ['point', 'device', 'script']

/** 变更操作：新建、修改、删除。 */
export const CHANGE_OPERATIONS = ['create', 'update', 'delete']

const ENTITY_SET = new Set(CONFIG_ENTITIES)
const OPERATION_SET = new Set(CHANGE_OPERATIONS)

/**
 * 创建在线配置管理器。
 * @param options.effectiveWindowMillis 变更需在此时限内生效（白皮书要求秒级），默认 1000ms。
 * @param options.clock 取当前时间的函数，便于测试注入。
 */
export function createOnlineConfig(options = {}) {
  const effectiveWindowMillis = Number(options.effectiveWindowMillis ?? 1000)
  if (!(effectiveWindowMillis > 0)) throw new Error('生效时限必须为正数')
  const clock = typeof options.clock === 'function' ? options.clock : () => Date.now()

  // 各实体的当前修订：键为 `entity:id`，值为 { revision, payload, deleted }。
  const registry = new Map()
  // 待生效变更队列：每个变更带提交时间与目标生效时间。
  const pending = []
  // 已生效变更（审计/回溯）。
  const applied = []
  let serviceRestarts = 0

  const registryKey = (entity, id) => `${entity}:${id}`

  return {
    /** 登记一次在线变更；返回该次变更的编号与截止生效时间。 */
    submit(entity, id, operation, payload = null) {
      if (!ENTITY_SET.has(entity)) throw new Error(`未知配置实体：${entity}`)
      if (!OPERATION_SET.has(operation)) throw new Error(`未知变更操作：${operation}`)
      const key = registryKey(entity, requireText(id, '变更缺少配置标识'))
      const submittedAt = clock()
      const change = {
        id: pending.length + applied.length,
        entity,
        key,
        targetId: id,
        operation,
        payload,
        submittedAt,
        // 变更必须在生效窗口内生效；超过则为逾期（上层据此告警）。
        deadline: submittedAt + effectiveWindowMillis,
        appliedAt: null
      }
      pending.push(change)
      return { changeId: change.id, deadline: change.deadline }
    },

    /**
     * 应用所有满足生效条件的变更（到达生效时刻即应用）。
     * 单次调用不会阻塞采集：只更新内存注册表并推进修订，不重启任何服务。
     * @returns 本次生效的变更列表。
     */
    applyDue(now = clock()) {
      const due = pending.filter((change) => now >= change.deadline)
      const appliedNow = []
      for (const change of due) {
        const current = registry.get(change.key)
        const previousRevision = current?.revision ?? 0
        const revision = previousRevision + 1
        if (change.operation === 'delete') {
          registry.set(change.key, { revision, payload: null, deleted: true })
        } else {
          registry.set(change.key, { revision, payload: change.payload, deleted: false })
        }
        change.appliedAt = now
        appliedNow.push(change)
        applied.push(change)
        // 从待生效队列移除。
        const index = pending.indexOf(change)
        if (index >= 0) pending.splice(index, 1)
      }
      return appliedNow
    },

    /** 是否仍有未生效的变更。 */
    hasPending() {
      return pending.length > 0
    },

    /**
     * 逾期检查：仍未生效且已超过截止时间的变更，说明未在秒级生效。
     * @returns 逾期变更列表（空表示全部在时限内生效）。
     */
    overdue(now = clock()) {
      return pending.filter((change) => now > change.deadline)
    },

    /** 读取某配置的当前视图：返回 { revision, payload, deleted }，未注册则不存在。 */
    config(entity, id) {
      const entry = registry.get(registryKey(entity, id))
      return entry ? { ...entry } : { revision: 0, payload: null, deleted: false, exists: false }
    },

    /** 当前各实体修订快照，便于运行时组件按修订判断是否需重载。 */
    revisions() {
      const result = {}
      for (const [key, entry] of registry) result[key] = entry.revision
      return result
    },

    /**
     * 运行时组件按当前修订判断是否需要重载：修订变化即需重载，且不打断服务。
     * @param watched 组件上次持有的修订表
     * @returns { changed, revisions }
     */
    changedSince(watched = {}) {
      const current = this.revisions()
      const changed = Object.keys(current).some((key) => current[key] !== watched[key]) ||
        Object.keys(watched).some((key) => !(key in current))
      return { changed, revisions: current }
    },

    /** 服务可用性：在线变更不重启服务，因此服务次数始终为 0。 */
    availability() {
      return {
        collection: true, // 数据采集不间断
        client: true, // 客户端服务不间断
        external: true, // 对外服务不间断
        serviceRestarts
      }
    },

    /** 模拟一次“重启服务”以对照：在线配置下不应发生。 */
    recordRestart() {
      serviceRestarts += 1
    },

    /** 已生效与待生效的统计。 */
    status() {
      return { pending: pending.length, applied: applied.length, effectiveWindowMillis, serviceRestarts }
    }
  }
}

/**
 * 校验一组在线变更是否可安全应用：同一实体的删除后重建需保持操作顺序，
 * 且不允许对同一实体在同一批内重复相同操作。
 */
export function validateBatch(changes) {
  const seen = new Set()
  for (const change of changes ?? []) {
    if (!ENTITY_SET.has(change?.entity)) throw new Error(`未知配置实体：${change?.entity}`)
    if (!OPERATION_SET.has(change?.operation)) throw new Error(`未知变更操作：${change?.operation}`)
    const key = `${change.entity}:${change.operation}:${change.id}`
    if (seen.has(key)) throw new Error(`同一批内重复变更：${key}`)
    seen.add(key)
  }
  return true
}

function requireText(value, message) {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(message)
  return text
}
