/**
 * 私有能力：产品/设备自己定义、**不进模型库**的 WoT 片段（属性 / 动作 / 事件）。
 *
 * ## 为什么是一份独立的两段合并逻辑，而不是再写一份物模型解析
 *
 * 「本体模型 + 私有片段」在装配里是**同一个命名空间**：点位键、告警、组态的绑定
 * 都按完整标识对齐，私有属性 `temperature` 与本体模型里的 `temperature` 对下游
 * 没有任何区别。所以所有消费方（装配计划、有效物模型、页面 affordance 列表、
 * 协议模板点名、TD 导出）必须先看到「合并后的三段能力」，再各自投影成自己的形状。
 *
 * 合并规则只此一处，判据是：
 *   - 段名与键名都与 WoT Thing Model 一致（`properties` / `actions` / `events`）；
 *   - 只认 JSON 对象，标量/数组/坏 JSON 一律按「该段为空」处理 —— 与
 *     `EffectiveModelService.affordancesOf()` 的宽容口径相同（一条坏行不该让整张
 *     装配页 500）；
 *   - **同键冲突由调用方拦**（{@link coreConflicts}），这里不静默去重：静默覆盖会让
 *     用户以为私有属性生效了，实际是本体模型那一份在跑。
 *
 * ## 存储形状
 *
 * 库里 `iot_assembly_state.private_model` 存的是**只含三段的 JSON 文本**，
 * 不带 `@context` / `@type` / `title`：它不是一份可发布的模型，只是一份能力清单。
 * 前端编辑器复用物模型表格（它总要生成一份完整文档），落库前用
 * {@link serializeSections} 剥回三段。
 */

/** WoT 的三段能力；顺序即页面与文档里的展示顺序。 */
export const PRIVATE_MODEL_SECTIONS = ['properties', 'actions', 'events'] as const

export type SectionName = (typeof PRIVATE_MODEL_SECTIONS)[number]

/** 一段能力：键是完整标识，值是原始 schema（对象）。 */
export type SectionDefinitions = Record<string, Record<string, unknown>>

export interface SectionBundle {
  properties: SectionDefinitions
  actions: SectionDefinitions
  events: SectionDefinitions
}

const SECTION_LABELS: Record<SectionName, string> = {
  properties: '属性',
  actions: '动作',
  events: '事件',
}

/** 与物模型表格的标识校验同一条正则（`thingModelDocument.ts` 的发布校验）。 */
const IDENTIFIER_PATTERN = /^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function definitionsOf(value: unknown): SectionDefinitions {
  const result: SectionDefinitions = {}
  if (!isPlainObject(value)) return result
  for (const [key, schema] of Object.entries(value)) {
    // 键为空、schema 不是对象：都不是这个平台能消费的能力项，按「没有」处理。
    if (key.trim().length === 0) continue
    if (!isPlainObject(schema)) continue
    result[key] = schema
  }
  return result
}

/** 空的三段。每次新建，避免调用方之间共享同一个可变对象。 */
export function emptySections(): SectionBundle {
  return { properties: {}, actions: {}, events: {} }
}

/** 把一段 JSON 文本（物模型文档或私有片段）解成三段；坏输入退化为空。 */
export function sectionsOf(document: string | null | undefined): SectionBundle {
  if (typeof document !== 'string') return emptySections()
  const trimmed = document.trim()
  if (trimmed.length === 0 || trimmed === 'null' || trimmed === '{}') return emptySections()
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return emptySections()
  }
  if (!isPlainObject(parsed)) return emptySections()
  return {
    properties: definitionsOf(parsed.properties),
    actions: definitionsOf(parsed.actions),
    events: definitionsOf(parsed.events),
  }
}

/** 任意一段有内容就说明这份装配「有东西可采集/可控制」。 */
export function hasCapabilities(sections: SectionBundle): boolean {
  return PRIVATE_MODEL_SECTIONS.some((section) => Object.keys(sections[section]).length > 0)
}

/**
 * 合并本体模型与私有片段：**私有段在后**（同名键由私有覆盖）。
 *
 * 覆盖语义只在「调用方已经用 {@link coreConflicts} 拦过」时成立；直接拿结果去
 * 判冲突是错的（那时第二条已经没了）。
 */
export function composeCoreSections(
  coreDocument: string | null | undefined,
  privateModel: string | null | undefined,
): SectionBundle {
  const core = sectionsOf(coreDocument)
  const priv = sectionsOf(privateModel)
  return {
    properties: { ...core.properties, ...priv.properties },
    actions: { ...core.actions, ...priv.actions },
    events: { ...core.events, ...priv.events },
  }
}

/**
 * 本体模型与私有片段里**同名**的能力项（人话，例如 `属性 temperature`）。
 *
 * 判据是「同一段内的键相同」：属性与事件同名是合法的（WoT 里它们本就住在不同的对象），
 * 与 `assembly-plan` 的组合冲突判据（`kind:key`）一致。
 */
export function coreConflicts(
  coreDocument: string | null | undefined,
  privateModel: string | null | undefined,
): string[] {
  const core = sectionsOf(coreDocument)
  const priv = sectionsOf(privateModel)
  const conflicts: string[] = []
  for (const section of PRIVATE_MODEL_SECTIONS) {
    for (const key of Object.keys(priv[section])) {
      if (core[section][key] !== undefined) conflicts.push(`${SECTION_LABELS[section]} ${key}`)
    }
  }
  return conflicts
}

/** 三段里**不合法**的标识（形状不符合 WoT 标识约定）。 */
export function invalidIdentifiers(sections: SectionBundle): string[] {
  const invalid: string[] = []
  for (const section of PRIVATE_MODEL_SECTIONS) {
    for (const key of Object.keys(sections[section])) {
      if (!IDENTIFIER_PATTERN.test(key)) invalid.push(`${SECTION_LABELS[section]} ${key}`)
    }
  }
  return invalid
}

/**
 * 三段 → 库里的文本；一段都没有时返回 `null`（列存 NULL，读侧恒出 `null`）。
 *
 * 顺序固定为属性 / 动作 / 事件，键序沿用对象插入序：保存一次之后读回的字符串
 * 与写进去的逐字节相同，`useAssembly` 的 JSON 快照比较才不会在保存后立刻变脏。
 */
export function serializeSections(sections: SectionBundle): string | null {
  const payload: Record<string, SectionDefinitions> = {}
  for (const section of PRIVATE_MODEL_SECTIONS) {
    const definitions = sections[section]
    if (Object.keys(definitions).length === 0) continue
    payload[section] = definitions
  }
  return Object.keys(payload).length === 0 ? null : JSON.stringify(payload)
}
