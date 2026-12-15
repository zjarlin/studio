/**
 * 从别的设备拷贝装配：把来源设备的组件与点位绑定整份搬到当前设备的草稿。
 *
 * 为什么是「拷贝」而不是「共用」：组件库是租户级共享的（组件 = 一种协议 + 一个物模型），
 * 而寄存器地址、倍率、偏移是**现场**知识，只属于这台设备。两台表接同一个网关、地址表
 * 一模一样时，用户不该手抄几十行寄存器；但也绝不能把地址写回组件定义 —— 那样改一台表
 * 会改掉所有引用者。所以这里只产出一份新的 `AssemblyConfiguration` 草稿，落库仍走原来的
 * 保存路径（乐观锁、整图重建都是那一份）。
 *
 * 四件事不替用户决定，只给默认值并允许复算：
 *   1. 连接复用本设备已有的，还是按来源新建副本 —— 端点（IP / 端口 / 从站 / 凭据）是现场
 *      事实，不能假设两台设备一样。默认：端点完全相同才复用，否则新建副本；用户选了副本
 *      就照办，端点重复只提示（见 `summary.duplicateCopies`）；
 *   2. 覆盖还是追加；
 *   3. 撞键的实例是**沿用**（产品模板套出来的空壳）还是**重编号**（同组件键下取最小空闲
 *      序号，点位前缀跟着改）—— 判据见组件实例那一段；
 *   4. 沿用实例时，若本设备与来源不是同一个组件定义，且本设备那份物模型里没有该项，就跳过
 *      （组件发过新版本、设备还指着另一条旧版定义），连带引用它们的动作/事件一起跳过，避免
 *      保存期整体回滚；同一个 `catalogId` 的升级由保存统一跟进，不做缺项过滤。
 *
 * 与 `applyProduct()` 的分工：那条是「产品模板 → 设备」，模板本来就没有现场点位，所以它
 * 把点位清空；这条是「设备 → 设备」，点位正是要带过来的东西，因此点位、动作、事件整份保留，
 * 只换标识（去掉来源的节点 id）与连接（按映射重新指向）。
 */
import { nextInstanceKey } from './componentKeys.mjs'

/** 连接映射里「不复用、按来源新建副本」的取值。 */
export const COPY_CONNECTION = '__copy__'

/**
 * 连接的端点指纹：驱动 + 协议码 + 连接地址（含查询参数里的从站号）。
 *
 * 用三个字段而不是只用 `connectionString`：同一个地址在两种协议下的解释不同，
 * 把 S7 的连接复用到 Modbus 点位上，保存期就会以「连接协议与组件协议不一致」失败。
 */
export function connectionSignature(connection) {
  if (!connection) return ''
  return [
    String(connection.driverId ?? ''),
    String(connection.protocolCode ?? ''),
    String(connection.connectionString ?? '')
  ].join('\u0000')
}

/**
 * 默认的连接映射：`来源连接 id → 目标连接 id | COPY_CONNECTION`。
 *
 * 判据顺序是「完全相同的端点 → 唯一同协议的连接 → 新建副本」：
 * - 端点完全相同通常意味着**就是同一台网关**（一台 PLC 上多个从站），直接复用才不会
 *   在两台设备上各建一条一模一样的连接；
 * - 只有一条同协议连接时，多半是这台设备已经接好了线、只是地址表要从别处抄过来；
 * - 其余情况新建副本：把来源的端点抄进草稿，让用户保存前在连接卡里按现场核一遍。
 */
export function defaultConnectionMapping(source, target) {
  const mapping = {}
  const existing = Array.isArray(target?.connections) ? target.connections : []
  const wanted = Array.isArray(source?.connections) ? source.connections : []
  for (const connection of wanted) {
    const id = connection?.id === undefined || connection?.id === null ? '' : String(connection.id)
    if (!id) continue
    const signature = connectionSignature(connection)
    const exact = existing.find((item) => item?.id && connectionSignature(item) === signature)
    if (exact) {
      mapping[id] = String(exact.id)
      continue
    }
    const sameProtocol = existing.filter(
      (item) =>
        item?.id &&
        String(item.driverId ?? '') === String(connection.driverId ?? '') &&
        String(item.protocolCode ?? '') === String(connection.protocolCode ?? '')
    )
    mapping[id] = sameProtocol.length === 1 ? String(sameProtocol[0].id) : COPY_CONNECTION
  }
  return mapping
}

/** 深拷贝草稿：入参可能还是 Vue 的响应式代理，直接展开会把代理带进结果。 */
function snapshot(value) {
  return JSON.parse(JSON.stringify(value ?? null))
}

/**
 * 按键名排序后的序列化，用来比较「内容是否相同」。
 *
 * 直接 `JSON.stringify` 比的是**键序**：服务端读侧按 `data class` 声明序出键，前端草稿
 * 可能被 `v-model` 改写过顺序，同内容会得到不同字符串。那样「没改动」会被判成「改了」，
 * 用户点一次应用就凭空多出一次未保存修改。
 */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value ?? null)
}

/**
 * 生成拷贝后的 draft 与一份可见的摘要。
 *
 * @param {object} source 来源设备的 `AssemblyConfiguration`
 * @param {object} target 当前设备的 `AssemblyConfiguration`
 * @param {{
 *   mode?: 'append'|'replace',
 *   connections?: Record<string, string>,
 *   instanceIdentifiers?: Record<string, { properties: string[], actions: string[], events: string[] }>
 * }} options `instanceIdentifiers` 是本设备已有实例在**本设备物模型**里能接受的三段标识；
 *   给了才过滤「模型版本不同」的项（见文件内 `missingAbility`）。
 * @returns {{ configuration: object, summary: object }}
 */
export function planAssemblyCopy(source, target, options = {}) {
  const mode = options.mode === 'replace' ? 'replace' : 'append'
  const from = snapshot(source) ?? {}
  const base = snapshot(target) ?? {}
  const mapping = options.connections ?? defaultConnectionMapping(from, base)
  /**
   * 拷贝前的目标快照，只在最后用来回答「这份结果到底改了什么」。
   *
   * 为什么不在最后拿入参 `target` 比：入参可能是 Vue 的响应式代理，`JSON.stringify`
   * 出来的键序会跟着代理走，同内容也可能不等。这里比的是两份我们自己生成的纯数据。
   */
  const before = canonical(base)

  const next = {
    expectedRevision: String(base.expectedRevision ?? '0'),
    modelId: base.modelId ?? null,
    productId: base.productId ?? null,
    components: Array.isArray(base.components) ? base.components : [],
    connections: Array.isArray(base.connections) ? base.connections : [],
    properties: Array.isArray(base.properties) ? base.properties : [],
    actions: Array.isArray(base.actions) ? base.actions : [],
    events: Array.isArray(base.events) ? base.events : [],
    enabled: base.enabled === true,
    protocol: base.protocol ?? null,
    connectionId: base.connectionId ?? null,
    privateModel: base.privateModel ?? null
  }
  // 覆盖：只清「这台设备自己装了什么」，连接不删 —— 连接是租户级共享的节点，
  // 可能还有别的设备在引用，删掉等于顺手拆了别人的线。
  if (mode === 'replace') {
    next.components = []
    next.properties = []
    next.actions = []
    next.events = []
    next.modelId = null
    next.protocol = null
    next.privateModel = null
    next.connectionId = null
  }

  /**
   * 本设备**已有**实例各自暴露的能力标识（槽位 → 三段各自的标识）。
   *
   * 只用来过滤「本设备这一台用的物模型里没有这一项」的绑定。这是真会发生的：
   * 组件是租户级共享的，后来发布过新版本，而老设备仍指向另一条旧版组件定义。把新版本
   * 的属性硬挂到旧版本实例上，接入页按 affordance 渲染时那一行**根本不会出现**，
   * 保存期却会以「属性不存在」失败 —— 两条路都以用户看不见的方式丢掉现场数据。
   * 与来源同 `catalogId` 时例外：保存会把实例 MODEL 边回填到定义当前版本，此时按实例上
   * 滞后的 `modelId` 过滤反而会丢掉本可落地的新增项（见 `missingAbility`）。
   *
   * **按段分开**是必须的：WoT 允许属性与动作同名（它们住在不同对象里），后端也按
   * `kind:key` 判冲突。合成一个并集会把「有同名属性、没有这个动作」误判成存在。
   * 新建的实例不在这张表里（它带的是来源的 modelId，能力必然存在），因此不过滤。
   */
  const instanceIdentifiers = options.instanceIdentifiers ?? {}
  // 只认**拷贝前**就存在的槽位：新建的实例带的是来源的 modelId，用来源能力判据；
  // 调用方即使把同名槽位塞进来（来源与目标同名），也不该拿它过滤新建的那一台。
  // 覆盖模式会把本设备的实例全清掉，于是「已有实例的物模型」不存在了 —— 此时不判。
  const preExistingSlots = new Set(
    (next.components ?? []).map((item) => `${item?.key}.${item?.instanceKey}`)
  )
  const targetComponentBySlot = new Map(
    (next.components ?? []).map((item) => [`${item?.key}.${item?.instanceKey}`, item])
  )
  const sourceComponentByKey = new Map(
    (from.components ?? []).map((item) => [String(item?.key ?? ''), item])
  )
  const knownSlots = Object.keys(instanceIdentifiers)
    .filter((slot) => preExistingSlots.has(slot))
    .sort((a, b) => b.length - a.length)
  /**
   * 该键在本设备已有实例里找不到对应段的能力标识时返回 true。
   *
   * 调用方必须给全三段（属性/动作/事件）：少给一段等于「那一段不判」，而漏判的后果
   * 是保存期整体回滚 —— 宁可让类型检查拦下，也不要一个「看起来能拷」的配置。
   */
  const missingAbility = (key, section) => {
    const text = String(key ?? '')
    for (const slot of knownSlots) {
      const prefix = `${slot}.`
      if (!text.startsWith(prefix)) continue
      // 组件库保存时会把实例的 MODEL 边回填到定义当前指向的版本。两条定义是同一个
      // catalogId 时，本设备保存后会与来源用同一份最新模型，按实例上可能滞后的
      // `modelId` 读到的 affordance 过滤会白白丢掉新版本刚加的项。
      const targetComponent = targetComponentBySlot.get(slot)
      const sourceComponent = sourceComponentByKey.get(String(targetComponent?.key ?? ''))
      const targetCatalogId = String(targetComponent?.catalogId ?? '')
      const sourceCatalogId = String(sourceComponent?.catalogId ?? '')
      if (targetCatalogId !== '' && targetCatalogId === sourceCatalogId) return false
      const identifiers = instanceIdentifiers[slot]?.[section]
      if (!Array.isArray(identifiers)) return false
      return !identifiers.includes(text.slice(prefix.length))
    }
    return false
  }

  const summary = {
    mode,
    components: 0,
    properties: 0,
    actions: 0,
    events: 0,
    renumbered: [],
    /** 目标上已存在、但没有任何绑定引用的空实例：沿用它的键，不重复建一台。 */
    reused: [],
    connections: [],
    /**
     * 落地后会与本设备已有连接（`existing`）或本次另一份副本（`copy`）**端点完全相同**的行。
     *
     * 这里只记录、不改变用户的选择：把「新建副本」静默改成「复用」会让用户之后
     * 在接入页改端点时，改到别的设备正在用的那条共享连接上 —— 那是跨设备的静默破坏。
     * 但两条同端点的连接会被采集 worker 各轮询一遍，所以界面必须把话说清楚。
     */
    duplicateCopies: [],
    dropped: { properties: 0, actions: 0, events: 0 },
    duplicates: { properties: 0, actions: 0, events: 0 },
    /**
     * 本设备已有实例的物模型里没有这个属性，因而跳过（组件模型版本不同时会发生）。
     *
     * 不跳过也不行：那些点位不会出现在接入页（页面按 affordance 渲染），
     * 保存期再以「属性不存在」整体回滚 —— 用户会以为拷贝成功。
     */
    missing: { properties: 0, actions: 0, events: 0 },
    /** 被跳过的具体键（界面逐条列出，光有计数没法判断是哪一个）。 */
    missingKeys: [],
    /**
     * 本体（无前缀命名空间）的处置：
     * - `copied`：本设备原本没有本体能力，来源整段搬（含本体连接）；
     * - `merged`：本设备已有本体，来源的无前缀绑定按本设备的能力清单并入；
     * - `skipped`：本设备已有本体、又读不到能力清单，无从判断能安放哪些，整段跳过；
     * - `none`：来源没有本体。
     */
    core: 'none',
    /** 本体整段跳过的条数（`copied` / `merged` 时恒为 0）。 */
    corePoints: 0
  }

  // ---------------------------------------------------------------- 连接
  //
  // 来源连接的节点 id 一律不带过来：那是另一台设备的连接节点，直接引用会把两台设备
  // 合成一条（改端点会同时影响它们）。复用的前提是**本设备上已经有同一条连接**。
  const resolved = new Map()
  const usedConnectionIds = new Set(
    next.connections.map((item) => (item?.id === undefined ? '' : String(item.id)))
  )
  /** 本设备原有的连接端点（不含本次新建的副本）：用来识别「多此一举的副本」。 */
  const existingSignatures = new Set(
    next.connections.filter((item) => item?.id).map(connectionSignature)
  )
  /** 本次已经建过的副本端点 → 副本 id：来源里两条同端点连接都选了副本时提示第二条。 */
  const draftSignatures = new Map()
  let draftIndex = 0
  for (const connection of Array.isArray(from.connections) ? from.connections : []) {
    const id = connection?.id === undefined || connection?.id === null ? '' : String(connection.id)
    if (!id) continue
    const decision = mapping[id]
    const reused =
      typeof decision === 'string' && decision !== COPY_CONNECTION && usedConnectionIds.has(decision)
    if (reused) {
      resolved.set(id, decision)
      summary.connections.push({
        sourceId: id,
        sourceName: String(connection.name ?? id),
        sourceAddress: String(connection.connectionString ?? ''),
        driverId: String(connection.driverId ?? ''),
        protocolCode: String(connection.protocolCode ?? ''),
        action: 'reuse',
        targetId: decision,
        // 复用到的这条是本设备自己的连接，启用状态照实报告（副本那边恒为 false）。
        enabled: next.connections.find((item) => String(item?.id ?? '') === decision)?.enabled === true
      })
      continue
    }
    // 走到这里只有两种可能：默认映射判的是「新建副本」，或者用户明确把它改成了副本。
    // 无论哪种都不覆盖 —— 只把「端点其实已经存在」记进摘要。默认映射不会在端点相同时
    // 给出副本，所以这条提示只会在用户明确选择、或来源自带重复连接时出现。
    const signature = connectionSignature(connection)
    const twinId = draftSignatures.get(signature)
    if (twinId !== undefined) {
      summary.duplicateCopies.push({
        sourceId: id,
        sourceName: String(connection.name ?? id),
        targetId: twinId,
        kind: 'copy'
      })
    } else if (existingSignatures.has(signature)) {
      const twin = next.connections.find(
        (item) => item?.id && connectionSignature(item) === signature
      )
      summary.duplicateCopies.push({
        sourceId: id,
        sourceName: String(connection.name ?? id),
        targetId: twin === undefined ? '' : String(twin.id),
        kind: 'existing'
      })
    }
    let draftId = ''
    do {
      draftIndex += 1
      draftId = `draft:copy:${draftIndex}`
    } while (usedConnectionIds.has(draftId))
    usedConnectionIds.add(draftId)
    const { id: _sourceId, ...rest } = connection
    // 副本连接一律先**停用**：端点是现场事实，而这台设备的现场还没人核对过。
    // 若照抄来源的 `enabled: true`，本设备已经启用采集时，保存那一刻就会拿另一个
    // 现场的 IP 开始轮询 —— 轻则一直报错，重则把同一台 PLC 读两遍。
    // 复用（`reuse`）不动，那是本设备自己已经在用的线。
    next.connections.push({ ...rest, id: draftId, enabled: false })
    draftSignatures.set(signature, draftId)
    resolved.set(id, draftId)
    summary.connections.push({
      sourceId: id,
      sourceName: String(connection.name ?? id),
      sourceAddress: String(connection.connectionString ?? ''),
      driverId: String(connection.driverId ?? ''),
      protocolCode: String(connection.protocolCode ?? ''),
      action: 'copy',
      targetId: draftId,
      // 界面要说清这条副本「还没启用」：用户保存后如果本设备已启用采集，
      // 会以为点位立刻在读了，实际要等他在接入页核对端点，再勾启用。
      enabled: false
    })
  }

  /** 来源连接 id → 本设备连接 id；`null` 表示解析不到（该行必须跳过）。 */
  const resolveConnection = (value) => {
    if (value === undefined || value === null || value === '') return null
    const target = resolved.get(String(value))
    return target === undefined ? null : target
  }

  // -------------------------------------------------------------- 旧版本体
  //
  // 来源可能还是改造前的装配（本体模型 / 本体协议 / 私有能力）。这三段与组件实例同处
  // 一台设备的命名空间，如果本设备已经有任何一段，就不能再并进来 —— 那会是两份
  // 同名能力，保存期直接以「组合后的能力标识冲突」失败。这时只拷组件那部分，并在
  // 摘要里说清「旧版本体没有拷贝」，而不是静默丢掉。
  //
  // 同一个 `组件键.实例键` 在来源里出现两次属于坏数据（装配保存本来就会拒绝
  // 「组件实例键不能重复」）。按槽位去重：否则「该实例的点位键要不要改前缀」会有两个
  // 互相矛盾的答案，而前缀重写只能挑一个 —— 静默把一台的点位挂到另一台上。
  const seenSlots = new Set()
  const sourceComponents = (Array.isArray(from.components) ? from.components : []).filter(
    (component) => {
      if (!component?.key || !component?.instanceKey) return false
      const slot = `${component.key}.${component.instanceKey}`
      if (seenSlots.has(slot)) return false
      seenSlots.add(slot)
      return true
    }
  )
  const sourcePrefixes = sourceComponents
    .filter((component) => component?.key && component?.instanceKey)
    .map((component) => `${component.key}.${component.instanceKey}.`)
  /**
   * 键是否不带任何**已存在实例**的前缀。
   *
   * 注意它**不能**当作「这是本体点位」用：`meter.instance9.ghost`（来源里那台
   * instance9 已经不存在）同样不带已存在实例的前缀。区分两者的是
   * {@link orphanKeyOf}，判据见那一段的注释。
   */
  const isCoreKey = (key) =>
    sourcePrefixes.every((prefix) => !String(key ?? '').startsWith(prefix))
  /**
   * 孤儿键：长得像「组件键.实例键.属性键」，可那个实例在来源里已经不存在。
   *
   * 为什么必须认出来：保存期 `compileAssemblyPlan()` 按组合后的能力清单逐条对键
   * （「属性不存在：…」「动作不存在：…」），把孤儿原样带进草稿 = 整次保存回滚。
   * 接入页把它们列在「未归属点位」里让用户自己删；拷贝这一侧跳过并计入 `dropped`。
   *
   * 判据不能只看「有没有点」：本体点位（私有能力 / 本体模型）是合法的无前缀键，
   * 它们不含点才是常态。所以只有「`组件键.实例键.` 三段、且这一对实例不在来源里」
   * 才算孤儿。第一段是现存组件键时按原件判；第一段不是任何组件键时，仍要排除
   * 「像实例键的坏数据」（来源里没有任何组件、却留着 `meter.instance9.ghost`）——
   * 那种键拷过去同样是「属性不存在」。区分办法是看第二段是不是 `instance<N>`
   * 形状：本体能力不会长成 `x.instance3.y`，而组件实例键的默认形状就是它。
   */
  /** 来源的实例槽位（重编号前的原键），供孤儿判据使用。 */
  const sourceSlots = new Set(
    sourceComponents.map((item) => `${item.key}.${item.instanceKey}`)
  )
  const sourceComponentKeys = new Set(sourceComponents.map((component) => String(component.key)))
  /**
   * 实例键的默认形状（`instance1` / `instance12`）。
   *
   * 只在「第一段不是任何现存组件键」时用来兜住坏数据；有组件时按 `sourceSlots`
   * 精确判，不用猜形状。
   */
  const INSTANCE_KEY_SHAPE = /^instance\d+$/
  const orphanKeyOf = (key) => {
    const parts = String(key ?? '').split('.')
    if (parts.length < 3) return false
    if (sourceComponentKeys.has(parts[0])) return !sourceSlots.has(`${parts[0]}.${parts[1]}`)
    // 来源没有任何组件（或这个组件键已经不在场），却留着 `meter.instance9.ghost`：
    // 它长得就像一个实例点位，保存期会以「属性不存在」拒绝。
    return INSTANCE_KEY_SHAPE.test(parts[1])
  }
  const filled = (value) =>
    value !== undefined && value !== null && value !== '' ? true : false
  const sourceHasCore = [from.modelId, from.protocol, from.privateModel, from.connectionId].some(filled)
  /**
   * 本设备是否已经**定了自己的本体能力**（模型 / 协议 / 私有能力）。
   *
   * 判据刻意不包含「无前缀点位」与「本体连接」：那两个是**绑定**，不是能力。
   * 从前把它们算进来，于是最该照抄的那一对——两台同型号设备、都从产品模板套出来
   * （模型与私有能力都在、点位空着）——被判成「本设备已有本体」，来源的无前缀点位
   * 整段丢掉，摘要只说「跳过了 N 个无前缀点位」。用户看到「拷贝成功」，要抄的那几十行
   * 寄存器却一条都没进来。
   */
  const targetOwnsCore = [next.modelId, next.protocol, next.privateModel].some(filled)
  /**
   * 能不能按段合并：本设备已有本体，**且**调用方给了本设备本体能接受的能力标识。
   *
   * 两者缺一都不能合并 —— 不知道本设备这份本体里有哪些键，就只好像从前那样整段跳过，
   * 否则会造出一份保存期以「属性不存在」整体回滚的配置（那比不拷更糟）。
   */
  const coreIdentifiers = options.coreIdentifiers
  const mergeCore = targetOwnsCore && coreIdentifiers !== undefined
  /**
   * 无前缀绑定在「本设备已有本体」时能否安放。
   *
   * 与组件实例的 `missingAbility` 同一条判据、同一套处置：本设备这份本体里没有这个键，
   * 挂上去既不会在接入页出现，保存期又会以「属性不存在 / 动作不存在」回滚整次保存。
   */
  const coreMissing = (key, section) => {
    if (!mergeCore) return false
    const identifiers = coreIdentifiers === undefined ? undefined : coreIdentifiers[section]
    if (!Array.isArray(identifiers)) return false
    return !identifiers.includes(String(key ?? ''))
  }
  let copyCorePoints = true
  if (sourceHasCore) {
    if (!targetOwnsCore) {
      // 本设备是空白：整段搬。来源的能力就是它的能力，绑定无须再过滤。
      next.modelId = from.modelId ?? null
      next.protocol = from.protocol ?? null
      next.privateModel = from.privateModel ?? null
      next.connectionId = resolveConnection(from.connectionId)
      summary.core = 'copied'
    } else if (mergeCore) {
      /**
       * 本设备已有本体：**按段合并**，不覆盖任何本设备已定的字段。
       *
       * 模型 / 协议 / 私有能力是这台设备的现场事实（可能指向同一模型的不同版本），
       * 一律保持本设备的；来源的绑定逐条判 `coreMissing`，能安放的才进来。
       *
       * 但要补一件事：本设备的「本体连接」还空着时，把来源那条映射后的连接填上。
       * 不填的话，刚拷进来的无前缀点位没有落点，保存期直接以
       * 「请先为本体绑定现场连接」拒绝 —— 点位明明在草稿里，用户却存不下去。
       */
      if (!filled(next.connectionId) && filled(from.connectionId)) {
        const resolvedCore = resolveConnection(from.connectionId)
        if (resolvedCore !== null) next.connectionId = resolvedCore
      }
      summary.core = 'merged'
    } else {
      summary.core = 'skipped'
      copyCorePoints = false
    }
  }

  // -------------------------------------------------------------- 组件实例
  //
  // 实例键在同一组件键下唯一，撞键时有两种不同的正确处置，区别在**目标那一台是不是
  // 空壳**：从产品模板套出来的设备本来就带着一整套实例，只是连接与点位还空着（那是
  // 「这台型号有几台表」的清单，不是已经接好线的对象）。那种实例正是本次要填的对象，
  // 再给它并一份重编号的副本，用户会看到两台「同一台表」，只有一台有点位。
  //
  // 沿用的判据是两条同时成立：
  //   1. 目标这个实例**没有被本设备任何点位/动作/事件引用**（有一条就不覆盖别人的绑定）；
  //   2. 它还没绑连接，或者映射给出的正是它原来那条（连接不一致就换序号 —— 那说明
  //      用户给这台表接了别的线，静默改掉等于替现场做决定）。
  // 其余情况一律换序号：追加的本义就是「再装一台」，绝不覆盖既有绑定。
  const usedSlots = new Set(
    next.components.map((component) => `${component?.key}.${component?.instanceKey}`)
  )
  const occupiedSlots = new Set()
  for (const list of [next.properties, next.actions, next.events]) {
    for (const item of list) {
      const key = String(item?.key ?? '')
      for (const component of next.components) {
        const slot = `${component?.key}.${component?.instanceKey}`
        if (key.startsWith(`${slot}.`)) occupiedSlots.add(slot)
      }
    }
  }
  /**
   * 拷贝**之前**目标就有的槽位。
   *
   * 只能对这批槽位谈「沿用」：`next.components` 在循环里还会长出本次新建的实例，
   * 拿「当前是否存在同名槽位」当判据，会把**刚拷进来**那一台当成空壳去填 ——
   * 来源里 `instance1` / `instance2` 两台表时，第一台换序号成 `instance2` 之后，
   * 第二台就会撞上它、被并进同一台，点位也只剩一份。
   */
  const originalSlots = new Set(usedSlots)
  /** 该槽位能否被「填满」而不是「再建一台」。 */
  const fillable = (component, slot) => {
    if (!originalSlots.has(slot)) return false
    if (occupiedSlots.has(slot)) return false
    const twin = next.components.find(
      (item) => `${item?.key}.${item?.instanceKey}` === slot
    )
    if (twin === undefined) return false
    const before = twin.connectionId
    if (before === undefined || before === null || before === '') return true
    return resolveConnection(component.connectionId) === before
  }
  const prefixMap = []
  for (const component of sourceComponents) {
    let instanceKey = String(component.instanceKey)
    let slot = `${component.key}.${instanceKey}`
    if (usedSlots.has(slot)) {
      if (!fillable(component, slot)) {
        instanceKey = nextInstanceKey(String(component.key), [...usedSlots])
        const nextSlot = `${component.key}.${instanceKey}`
        summary.renumbered.push({ from: slot, to: nextSlot })
        prefixMap.push([`${slot}.`, `${nextSlot}.`])
        slot = nextSlot
      } else {
        // 空壳：沿用实例键，把来源的连接挂到目标这一行上。
        // 不替换目标行本身 —— 它带着本设备的节点 id 与目录关联；来源的 `id` 也不带过来。
        const twin = next.components.find(
          (item) => `${item?.key}.${item?.instanceKey}` === slot
        )
        const resolvedConnection = resolveConnection(component.connectionId)
        if (twin !== undefined && resolvedConnection !== null) {
          twin.connectionId = resolvedConnection
        }
        // 只把「真的填了东西」的算作沿用：来源这一台本来也没接线时，目标保持原样，
        // 摘要里说「填进去了」会是假话（`hasChanges` 也据此决定能不能点应用）。
        if (resolvedConnection !== null) summary.reused.push(slot)
        usedSlots.add(slot)
        continue
      }
    }
    usedSlots.add(slot)
    const { id: _sourceId, ...rest } = component
    next.components.push({
      ...rest,
      instanceKey,
      connectionId: resolveConnection(rest.connectionId)
    })
    summary.components += 1
  }
  // 长的前缀先匹配：`meter.instance1.` 与 `meter.instance10.` 共存时不能先撞短的。
  prefixMap.sort((a, b) => b[0].length - a[0].length)
  const remapKey = (key) => {
    const text = String(key ?? '')
    const found = prefixMap.find(([prefix]) => text.startsWith(prefix))
    return found === undefined ? text : `${found[1]}${text.slice(found[0].length)}`
  }

  // 组件换了实例键之后，动作步骤/事件条件里引用的属性键也要跟着换；
  // 这些引用不带组件前缀之外的语义，仍然只按前缀重写。
  const remapStep = (step) => {
    if (!step || step.propertyKey === undefined || step.propertyKey === null) return step
    return { ...step, propertyKey: remapKey(step.propertyKey) }
  }

  // ------------------------------------------------------------------ 点位
  const existingPointKeys = new Set(next.properties.map((point) => String(point?.key ?? '')))
  /**
   * 本设备已有（含新落地）的点位标识。
   *
   * 保存期的唯一性判据同时对 `key` 与 `id` 生效：草稿 id 即使带 `draft:` 前缀也不能
   * 与已有行撞（同一条装配里两条点位共用一个标识，保存期同样报「不能为空或重复」）。
   */
  const usedPropertyIds = new Set(
    next.properties.map((point) => String(point?.id ?? '')).filter((id) => id.length > 0)
  )
  /**
   * 新落地点位的草稿标识：`draft:copy:point:<n>`。
   *
   * 必须给：保存期 `compileAssemblyPlan()` 的「属性实例标识」要求每条点位的 `id`
   * 非空且互不重复（Kotlin 的 `unique(...)` 原样照抄）。来源的 `id` 是**来源设备**
   * 的交互实例节点号，绝不能带过来；不给新的就是「属性实例标识不能为空或重复」，
   * 整次保存回滚 —— 用户看到的是「拷贝成功、保存失败」。
   *
   * `draft:` 前缀是既有约定：写侧按它判「新建」，不会把这些字符串当图节点号去查
   * （见 `saveComponents()` / `saveConnections()` 的同名判据）。
   */
  const draftPointPrefix = 'draft:copy:point:'
  let draftPointIndex = 0
  const nextDraftPointId = () => {
    let id = ''
    do {
      draftPointIndex += 1
      id = `${draftPointPrefix}${draftPointIndex}`
    } while (usedPropertyIds.has(id))
    usedPropertyIds.add(id)
    return id
  }


  /**
   * 被跳过的属性键，按原因分开记。
   *
   * 分开是必要的：动作步骤 / 事件条件引用的属性没能落地时，那个动作/事件也必须跳过
   * （否则保存期以「引用的属性尚未绑定」整体回滚），而它该记进「模型版本没有」还是
   * 「连接没落地」取决于属性为什么没来 —— 两句话给的是两条完全不同的处置建议。
   */
  const skippedByModel = new Set()
  for (const point of Array.isArray(from.properties) ? from.properties : []) {
    if (!point?.key) continue
    const orphan = orphanKeyOf(point.key)
    if (orphan) {
      // 来源自己就对不上实例：拷过去保存期必然以「属性不存在」回滚整次保存。
      summary.dropped.properties += 1
      continue
    }
    if (!copyCorePoints && isCoreKey(point.key)) {
      summary.corePoints += 1
      continue
    }
    if (isCoreKey(point.key) && coreMissing(point.key, 'properties')) {
      summary.missing.properties += 1
      summary.missingKeys.push(point.key)
      skippedByModel.add(`property:${point.key}`)
      continue
    }
    const key = remapKey(point.key)
    if (existingPointKeys.has(key)) {
      summary.duplicates.properties += 1
      continue
    }
    if (missingAbility(key, 'properties')) {
      summary.missing.properties += 1
      // 记下具体是哪几项：只说「跳过 1 个点位」，用户没法判断该不该去切模型版本。
      summary.missingKeys.push(key)
      skippedByModel.add(`property:${key}`)
      continue
    }
    const connectionId = resolveConnection(point.connectionId)
    if (connectionId === null) {
      summary.dropped.properties += 1
      continue
    }
    existingPointKeys.add(key)
    const { id: _sourceId, ...rest } = point
    next.properties.push({ ...rest, key, connectionId, id: nextDraftPointId() })
    summary.properties += 1
  }

  // ------------------------------------------------------------- 动作 / 事件
  const propertyKeySet = new Set(next.properties.map((point) => String(point?.key ?? '')))
  const existingActionKeys = new Set(next.actions.map((action) => String(action?.key ?? '')))
  for (const action of Array.isArray(from.actions) ? from.actions : []) {
    if (!action?.key) continue
    if (orphanKeyOf(action.key)) {
      // 与孤儿点位同理：保存期以「动作不存在」回滚整次保存。
      summary.dropped.actions += 1
      continue
    }
    if (isCoreKey(action.key) && !copyCorePoints) {
      summary.corePoints += 1
      continue
    }
    if (isCoreKey(action.key) && coreMissing(action.key, 'actions')) {
      summary.missing.actions += 1
      summary.missingKeys.push(action.key)
      continue
    }
    const key = remapKey(action.key)
    if (existingActionKeys.has(key)) {
      summary.duplicates.actions += 1
      continue
    }
    if (missingAbility(key, 'actions')) {
      summary.missing.actions += 1
      summary.missingKeys.push(key)
      continue
    }
    const { id: _sourceId, connectionId: sourceConnection, steps, ...rest } = action
    // 动作步骤必须落在一条**真实存在**的属性绑定上：属性被跳过（模型版本不同、
    // 连接悬空）时，把动作原样带过来，保存期只会得到「动作引用的属性尚未绑定」，
    // 并让整次保存回滚。宁可少拷一个动作并说清楚。
    const stepKeys = (Array.isArray(steps) ? steps : [])
      .filter((step) => step?.kind !== 'DELAY' && step?.propertyKey !== undefined)
      .map((step) => remapKey(step.propertyKey))
    const brokenStep = stepKeys.find((stepKey) => !propertyKeySet.has(stepKey))
    if (brokenStep !== undefined) {
      // 原因跟着那个属性走：它是因为模型版本缺项没来，还是因为连接没落地没来。
      if (skippedByModel.has(`property:${brokenStep}`)) {
        summary.missing.actions += 1
        summary.missingKeys.push(key)
      } else {
        summary.dropped.actions += 1
      }
      continue
    }
    const connectionId = resolveConnection(sourceConnection)
    if (sourceConnection !== undefined && sourceConnection !== null && connectionId === null) {
      summary.dropped.actions += 1
      continue
    }
    existingActionKeys.add(key)
    next.actions.push({
      ...rest,
      key,
      ...(connectionId === null ? {} : { connectionId }),
      steps: (Array.isArray(steps) ? steps : []).map(remapStep)
    })
    summary.actions += 1
  }

  const existingEventKeys = new Set(next.events.map((event) => String(event?.key ?? '')))
  for (const event of Array.isArray(from.events) ? from.events : []) {
    if (!event?.key) continue
    if (orphanKeyOf(event.key)) {
      summary.dropped.events += 1
      continue
    }
    if (isCoreKey(event.key) && !copyCorePoints) {
      summary.corePoints += 1
      continue
    }
    if (isCoreKey(event.key) && coreMissing(event.key, 'events')) {
      summary.missing.events += 1
      summary.missingKeys.push(event.key)
      continue
    }
    const key = remapKey(event.key)
    if (existingEventKeys.has(key)) {
      summary.duplicates.events += 1
      continue
    }
    if (missingAbility(key, 'events')) {
      summary.missing.events += 1
      summary.missingKeys.push(key)
      continue
    }
    const { id: _sourceId, connectionId: sourceConnection, condition, ...rest } = event
    // 条件事件挂在一个不可读的属性上，保存期会以「条件引用的属性不可读」回滚整次保存。
    const conditionKey =
      condition !== null && condition !== undefined && filled(condition.propertyKey)
        ? remapKey(condition.propertyKey)
        : undefined
    if (conditionKey !== undefined && !propertyKeySet.has(conditionKey)) {
      if (skippedByModel.has(`property:${conditionKey}`)) {
        summary.missing.events += 1
        summary.missingKeys.push(key)
      } else {
        summary.dropped.events += 1
      }
      continue
    }
    const connectionId = resolveConnection(sourceConnection)
    if (sourceConnection !== undefined && sourceConnection !== null && connectionId === null) {
      summary.dropped.events += 1
      continue
    }
    existingEventKeys.add(key)
    next.events.push({
      ...rest,
      key,
      ...(connectionId === null ? {} : { connectionId }),
      ...(condition
        ? {
            condition: {
              ...condition,
              ...(filled(condition.propertyKey)
                ? { propertyKey: remapKey(condition.propertyKey) }
                : {})
            }
          }
        : {})
    })
    summary.events += 1
  }

  /**
   * 这份结果是否真的改动了草稿。
   *
   * `summary.components + summary.reused.length` **不能**当判据：组件实例只是可替换
   * 内容的一种。改造前的设备（只有本体模型 + 本体点位，没有组件库实例）与「一台
   * PLC 直连」的简单设备都没有组件，拷过来的本体点位、连接、模型全都会落地，但按
   * 那个表达式算出来是 0 —— 界面上的「应用到草稿」永远是灰的，功能等于不存在。
   *
   * 反过来也不能恒为 true：来源与本设备完全一样时（同一条连接、同一批点位、同键
   * 重复保留），点一次应用什么都不会变，`dirty` 也仍然是 false。
   */
  const changed = canonical(next) !== before
  return { configuration: next, summary: { ...summary, changed } }
}
