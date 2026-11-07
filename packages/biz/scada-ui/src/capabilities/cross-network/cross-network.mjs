// 跨网连接（白皮书 §5.4.2）：解决无固定 IP、IP 不可见与强隔离环境下的网络连通。
// 根据两端的连通条件选择连接方式：直连、逆向连接（一端或两端无 IP）、隔离穿透。
// 纯计算，不接触 DOM、网络与后端：这里只做方式选择与连接计划编排。

/** 连接方式：直连、逆向连接、隔离穿透。 */
export const CONNECTION_METHODS = {
  DIRECT: 'DIRECT', // 双方都有可见地址，直接建链
  REVERSE: 'REVERSE', // 逆向连接：无 IP 的一端主动外联到有 IP 的一端
  PASSTHROUGH: 'PASSTHROUGH' // 隔离穿透：经网闸/强隔离策略下的中继穿透
}

/** 一端的连通条件。 */
export function defineEndpoint(input) {
  return {
    id: requireText(input?.id, '连接端缺少标识'),
    role: input?.role ?? 'PEER', // PROVIDER（数据提供端）/ CONSUMER（数据采集端）/ PEER
    // 是否有固定（可被对方直达）的 IP 地址。
    fixedIp: Boolean(input?.fixedIp),
    // 是否位于 NAT 之后（IP 不可见，只能出不可入）。
    behindNat: Boolean(input?.behindNat),
    // 是否处于强隔离环境（网闸/严格准入准出策略，禁止 TCP 握手）。
    isolated: Boolean(input?.isolated),
    // 允许监听（被动接受连接）；隔离环境里通常不允许。
    canListen: input?.canListen ?? true
  }
}

/**
 * 选择跨网连接方式。
 * 规则（与白皮书场景对应）：
 * - 任一端处于强隔离环境 → 隔离穿透；
 * - 双方都有固定 IP 且都允许监听 → 直连；
 * - 其余（一端或两端无固定 IP / 在 NAT 后）→ 逆向连接。
 * @returns { method, reason }
 */
export function selectMethod(a, b) {
  const left = defineEndpoint(a)
  const right = defineEndpoint(b)
  if (left.isolated || right.isolated) {
    return { method: CONNECTION_METHODS.PASSTHROUGH, reason: '存在强隔离端，需经中继穿透' }
  }
  if (left.fixedIp && right.fixedIp && left.canListen && right.canListen) {
    return { method: CONNECTION_METHODS.DIRECT, reason: '双方地址可见且可监听' }
  }
  return { method: CONNECTION_METHODS.REVERSE, reason: '至少一端无固定 IP 或位于 NAT 之后' }
}

/**
 * 生成连接计划：谁监听、谁外联、经何通道。
 * - 直连：有固定 IP 的一端监听，另一端外联。
 * - 逆向连接：无 IP/NAT 端总是主动外联到地址可见端（提供端或采集端均可）。
 * - 隔离穿透：双方均外联到中继（网闸内的转发服务），由中继对接。
 * @param provider 数据提供端；@param consumer 数据采集端；@param options.relay 隔离穿透的中继端点
 * @returns { method, reason, listener, dialer, relay, channel }
 */
export function planConnection(provider, consumer, options = {}) {
  const from = defineEndpoint({ ...provider, role: 'PROVIDER' })
  const to = defineEndpoint({ ...consumer, role: 'CONSUMER' })
  const { method, reason } = selectMethod(from, to)
  if (method === CONNECTION_METHODS.PASSTHROUGH) {
    const relay = options.relay ? defineEndpoint({ ...options.relay, role: 'RELAY' }) : null
    if (!relay) throw new Error('隔离穿透需要提供中继端点')
    return {
      method,
      reason,
      // 隔离环境下双方都不能被直达，只能各自外联到中继。
      listener: null,
      dialer: [from.id, to.id],
      relay: relay.id,
      channel: `relay:${relay.id}`
    }
  }
  if (method === CONNECTION_METHODS.DIRECT) {
    // 采集端外联到提供端（提供端地址可见）。
    return {
      method,
      reason,
      listener: from.id,
      dialer: [to.id],
      relay: null,
      channel: `direct:${from.id}`
    }
  }
  // 逆向连接：无固定 IP 的一端作为外联方，地址可见的一端作为监听方。
  const fromVisible = from.fixedIp && !from.behindNat
  const toVisible = to.fixedIp && !to.behindNat
  if (fromVisible && !toVisible) {
    return { method, reason, listener: from.id, dialer: [to.id], relay: null, channel: `reverse:${from.id}` }
  }
  if (toVisible && !fromVisible) {
    // 提供端无 IP：由提供端外联到采集端的监听端口（只有采集端有 IP 的场景）。
    return { method, reason, listener: to.id, dialer: [from.id], relay: null, channel: `reverse:${to.id}` }
  }
  // 双方都无固定 IP：各自外联到一个公共会合点（既有两端都无 IP 的场景）。
  const rendezvous = options.rendezvous ? defineEndpoint({ ...options.rendezvous, role: 'RENDEZVOUS' }) : null
  if (!rendezvous) throw new Error('双方均无固定 IP 时需要提供会合点')
  return {
    method,
    reason,
    listener: rendezvous.id,
    dialer: [from.id, to.id],
    relay: rendezvous.id,
    channel: `rendezvous:${rendezvous.id}`
  }
}

/**
 * 校验一个连接计划是否自洽：直连/逆向连接必须且只有一个监听方；
 * 隔离穿透必须且只有中继监听（或双方都外联）；监听方必须在拨号方集合之外。
 */
export function validatePlan(plan) {
  const dialers = new Set(plan.dialer ?? [])
  if (dialers.size !== (plan.dialer ?? []).length) throw new Error('拨号端存在重复')
  if (plan.listener !== null && dialers.has(plan.listener)) {
    throw new Error('监听端不能同时是拨号端')
  }
  if (plan.method === CONNECTION_METHODS.PASSTHROUGH && plan.relay === null) {
    throw new Error('隔离穿透必须经中继')
  }
  if (plan.method === CONNECTION_METHODS.DIRECT && (plan.listener === null || dialers.size !== 1)) {
    throw new Error('直连必须一端监听、一端拨号')
  }
  return true
}

function requireText(value, message) {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(message)
  return text
}
