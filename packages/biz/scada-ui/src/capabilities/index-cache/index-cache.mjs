// 索引缓存机制（白皮书 §5.2.3）：多级索引与多种缓存降低对物理磁盘的访问频次。
// 分三类：数据读缓存（命中即返回）、数据写缓存（先写缓存、后台队列落库）、
// 数据检索缓存（相同查询直接返回结果集）。纯计算，不接触 DOM、网络与后端。

/**
 * 创建读缓存：LRU + 容量上限 + 可选 TTL。
 * 命中即返回；未命中返回 undefined，由调用方回源并 put。
 * @param options capacity 最大条目数；@param options ttlMillis 过期毫秒（不设则不过期）
 */
export function createReadCache(options = {}) {
  const capacity = Number(options.capacity ?? 1000)
  if (!Number.isInteger(capacity) || capacity <= 0) throw new Error('读缓存容量必须是正整数')
  const ttlMillis = options.ttlMillis ?? null
  // Map 保持插入顺序，用于 LRU：命中/写入时删后插，淘汰取最早键。
  const entries = new Map()
  let hits = 0
  let misses = 0

  return {
    /** 读取：命中返回 { hit: true, value }；未命中返回 { hit: false, value: undefined }。 */
    get(key, now = Date.now()) {
      const entry = entries.get(key)
      if (!entry) {
        misses += 1
        return { hit: false, value: undefined }
      }
      if (ttlMillis !== null && now - entry.storedAt >= ttlMillis) {
        entries.delete(key)
        misses += 1
        return { hit: false, value: undefined }
      }
      // 刷新 LRU 位置。
      entries.delete(key)
      entries.set(key, entry)
      hits += 1
      return { hit: true, value: entry.value }
    },
    /** 写入缓存，超过容量淘汰最久未用条目。 */
    put(key, value, now = Date.now()) {
      if (entries.has(key)) entries.delete(key)
      entries.set(key, { value, storedAt: now })
      while (entries.size > capacity) {
        const oldest = entries.keys().next().value
        entries.delete(oldest)
      }
      return entries.size
    },
    /** 失效指定键；@returns 是否确实删除了条目。 */
    invalidate(key) {
      return entries.delete(key)
    },
    clear() {
      entries.clear()
    },
    /** 当前缓存中的所有键（按 LRU 顺序，最早在前）。 */
    keys() {
      return [...entries.keys()]
    },
    stats() {
      return { size: entries.size, capacity, hits, misses, hitRate: hits + misses === 0 ? 0 : hits / (hits + misses) }
    }
  }
}

/**
 * 创建写缓存：数据更新只写缓存，由后台队列按批落库。
 * 同一键多次写入只保留最新值（合并），落库时按写入顺序输出。
 * @param options flushThreshold 待落库条数达到该值即提示可刷盘；@param options flushIntervalMillis 周期刷盘提示
 */
export function createWriteCache(options = {}) {
  const flushThreshold = Number(options.flushThreshold ?? 1000)
  if (!Number.isInteger(flushThreshold) || flushThreshold <= 0) throw new Error('刷盘阈值必须是正整数')
  const flushIntervalMillis = options.flushIntervalMillis ?? null
  // 待落库：键 → 最新值；顺序表记录首次进入队列的键序，保证落库顺序稳定。
  const pending = new Map()
  const order = []
  let dirtySince = null

  return {
    /** 写缓存：返回累计待落库条数。 */
    write(key, value, now = Date.now()) {
      if (!pending.has(key)) order.push(key)
      pending.set(key, value)
      if (dirtySince === null) dirtySince = now
      return pending.size
    },
    /** 是否到达刷盘时机：条数达阈值或距首次写入超过周期。 */
    shouldFlush(now = Date.now()) {
      if (pending.size === 0) return false
      if (pending.size >= flushThreshold) return true
      return flushIntervalMillis !== null && dirtySince !== null && now - dirtySince >= flushIntervalMillis
    },
    /** 取出并清空待落库数据（按写入顺序），返回 [key, value] 列表。 */
    flush() {
      const batch = order.map((key) => [key, pending.get(key)])
      pending.clear()
      order.length = 0
      dirtySince = null
      return batch
    },
    /** 查看当前待落库快照，不清空。 */
    snapshot() {
      return order.map((key) => [key, pending.get(key)])
    },
    /** 主动丢弃某键的待落库写入（例如该键已由回源纠正）。 */
    discard(key) {
      if (!pending.delete(key)) return false
      const index = order.indexOf(key)
      if (index >= 0) order.splice(index, 1)
      if (pending.size === 0) dirtySince = null
      return true
    },
    stats() {
      return { pending: pending.size, flushThreshold, flushIntervalMillis, dirtySince }
    }
  }
}

/**
 * 创建检索缓存：相同查询直接返回结果集，减少重复查询响应时间。
 * 查询以「归一化后的查询对象」为键，避免字段顺序不同导致缓存未命中。
 * @param options capacity 最大结果集数
 */
export function createQueryCache(options = {}) {
  const capacity = Number(options.capacity ?? 200)
  if (!Number.isInteger(capacity) || capacity <= 0) throw new Error('检索缓存容量必须是正整数')
  const readCache = createReadCache({ capacity })
  return {
    /** 计算查询的归一化键：对象键排序后序列化，数组保持原序。 */
    key(query) {
      return normalize(query)
    },
    /** 取缓存结果；未命中返回 { hit: false }。 */
    get(query) {
      return readCache.get(this.key(query))
    },
    /** 存结果集。 */
    put(query, rows) {
      return readCache.put(this.key(query), rows)
    },
    /** 数据变更后按前缀失效相关查询（例如某设备的所有查询）。 */
    invalidatePrefix(prefix) {
      let removed = 0
      for (const key of readCache.keys()) {
        if (key.startsWith(prefix)) {
          readCache.invalidate(key)
          removed += 1
        }
      }
      return removed
    },
    clear() {
      readCache.clear()
    },
    stats() {
      return readCache.stats()
    }
  }
}

/** 把查询对象归一化为稳定字符串键（对象键递归排序，数组顺序保留）。 */
export function normalize(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null)
  if (Array.isArray(value)) return `[${value.map((item) => normalize(item)).join(',')}]`
  const keys = Object.keys(value).sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${normalize(value[key])}`).join(',')}}`
}
