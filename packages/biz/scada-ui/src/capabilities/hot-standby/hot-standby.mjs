// 系统冗余（白皮书 §5.4.1）：双机热备。主数据库实时同步到热备数据库，
// 主库宕机时热备立即接管（切换最短可达 1 秒），主库恢复后自动补齐断线期间的
// 全部历史、报警与统计数据。内核只做角色状态机、复制水位与接管/补齐判定，
// 不接触 DOM、网络与后端。

/** 需要同步的数据流：实时、历史、统计、报警、操作事件。 */
export const REPLICATION_STREAMS = ['realtime', 'history', 'statistics', 'alarm', 'event']

const STREAM_SET = new Set(REPLICATION_STREAMS)

/** 节点角色：主库、热备、失联（既非主也非备，等待人工介入或重新加入）。 */
export const NODE_ROLES = { PRIMARY: 'PRIMARY', STANDBY: 'STANDBY', OFFLINE: 'OFFLINE' }

/**
 * 创建双机热备协调器。
 * @param options.nodeId           本节点标识
 * @param options.heartbeatTimeout 心跳超时（毫秒）；超过视为对端失联，默认 1000（白皮书 1 秒接管）
 * @param options.catchUpWindow    恢复后需要补齐的最大断开窗口（毫秒）
 */
export function createHotStandby(options = {}) {
  const nodeId = requireText(options.nodeId, '热备节点缺少标识')
  const heartbeatTimeout = Number(options.heartbeatTimeout ?? 1000)
  if (!(heartbeatTimeout > 0)) throw new Error('心跳超时必须为正数')
  const catchUpWindow = Number(options.catchUpWindow ?? 5 * 60 * 1000)

  let role = options.role === NODE_ROLES.STANDBY ? NODE_ROLES.STANDBY : NODE_ROLES.PRIMARY
  // 各数据流的复制水位：已应用到热备的最大序号与已提交到主库的最大序号。
  const streams = Object.fromEntries(REPLICATION_STREAMS.map((name) => [name, { applied: -1, committed: -1 }]))
  // 心跳记录：主备各自最近一次心跳时间。
  const heartbeats = { PRIMARY: 0, STANDBY: 0 }
  // 断开窗口：主库失联开始的时间，用于恢复后补齐。
  let disconnectedSince = null

  return {
    nodeId,
    role: () => role,
    /** 记录对端/自身心跳；用于失联判定。 */
    heartbeat(peer, at) {
      const key = peer === NODE_ROLES.PRIMARY || peer === NODE_ROLES.STANDBY ? peer : null
      if (!key) throw new Error(`未知心跳来源：${peer}`)
      heartbeats[key] = Number(at)
    },
    /** 主库提交一条数据到某数据流，返回该流的提交水位。 */
    commit(stream, seq) {
      requireStream(stream)
      if (role !== NODE_ROLES.PRIMARY) throw new Error('只有主库可以提交数据')
      streams[stream].committed = Math.max(streams[stream].committed, Number(seq))
      return streams[stream].committed
    },
    /**
     * 热备收到主库对某数据流的提交通告（复制消息头），推进该流的「已提交」水位。
     * 通告可以领先于已应用的数据，二者之差即为滞后。
     */
    notice(stream, seq) {
      requireStream(stream)
      if (role !== NODE_ROLES.STANDBY) throw new Error('只有热备接收复制通告')
      streams[stream].committed = Math.max(streams[stream].committed, Number(seq))
      return streams[stream].committed
    },
    /**
     * 热备应用一条已复制的数据，推进该流的应用水位。应用水位不允许超过已提交水位。
     */
    apply(stream, seq) {
      requireStream(stream)
      if (role !== NODE_ROLES.STANDBY) throw new Error('只有热备可以应用复制数据')
      const value = Number(seq)
      streams[stream].committed = Math.max(streams[stream].committed, value)
      streams[stream].applied = Math.max(streams[stream].applied, value)
      return streams[stream].applied
    },
    /**
     * 判定主库是否失联：最近一次主库心跳距 now 超过 heartbeatTimeout。
     * @returns { offline, since }；失联时 since 为判定的时间点。
     */
    primaryHealthy(now) {
      const last = heartbeats.PRIMARY
      if (last === 0) return { offline: true, since: now }
      // 达到心跳超时即视为失联：白皮书要求切换最短可达 1 秒，边界取等号。
      return { offline: Number(now) - last >= heartbeatTimeout, since: last }
    },
    /**
     * 尝试由本热备接管：主库失联时立即提升为主库，记录断开窗口起点。
     * @returns { elected, role, since }
     */
    takeover(now) {
      if (role !== NODE_ROLES.STANDBY) return { elected: false, role, since: null }
      const health = this.primaryHealthy(now)
      if (!health.offline) return { elected: false, role, since: null }
      role = NODE_ROLES.PRIMARY
      disconnectedSince = health.since
      return { elected: true, role, since: disconnectedSince }
    },
    /**
     * 主库恢复后计算需要补齐的窗口：以断开起点为界，返回每个数据流需要补齐的序号区间。
     * @returns { streams, window }；streams 中 applied<committed 的流即为有缺口的流。
     */
    catchUpPlan(now) {
      if (disconnectedSince === null) return { streams: [], window: 0 }
      const window = Math.min(Number(now) - disconnectedSince, catchUpWindow)
      const plan = REPLICATION_STREAMS.map((name) => ({
        stream: name,
        applied: streams[name].applied,
        committed: streams[name].committed,
        missing: Math.max(0, streams[name].committed - streams[name].applied)
      })).filter((item) => item.missing > 0)
      return { streams: plan, window }
    },
    /** 标记补齐完成，清除断开窗口。 */
    completeCatchUp() {
      disconnectedSince = null
    },
    /** 当前复制水位快照。 */
    status() {
      return {
        role,
        disconnectedSince,
        streams: REPLICATION_STREAMS.map((name) => ({ stream: name, ...streams[name] })),
        lag: REPLICATION_STREAMS.map((name) => streams[name].committed - streams[name].applied)
      }
    },
    /** 判定复制是否已全部追平（各流应用水位都不落后于已提交水位）。 */
    inSync() {
      return REPLICATION_STREAMS.every((name) => streams[name].applied >= streams[name].committed)
    }
  }
}

function requireStream(stream) {
  if (!STREAM_SET.has(stream)) throw new Error(`未知复制数据流：${stream}`)
}

function requireText(value, message) {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(message)
  return text
}
