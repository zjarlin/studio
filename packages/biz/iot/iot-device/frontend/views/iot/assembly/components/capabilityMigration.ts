import type { ActionBinding, EventBinding, PropertyConfiguration } from '../shared/types'
import { hasCapabilities, sectionsOf, type SectionBundle } from '../../../../../shared/private-model.ts'

/**
 * 存量能力迁移的**纯逻辑**部分（无 Vue / 无网络），便于单测。
 *
 * 页面（`LegacyCapabilitiesMigration.vue`）只负责交互与请求编排；这里回答三个问题：
 *   1. 私有能力要发布成模型库的一行，**键**叫什么；
 *   2. 新组件的**标题**叫什么（服务端按「协议 + 模型」派生键，标题由前端给）；
 *   3. 转换过程中哪些东西**不该动**。
 *
 * 为什么不复用 `productTemplate.ts`：那份处理的是旧产品上「现场连接 + 点位」的整体形态，
 * 转换后只保留协议种类、清空现场地址，等设备接入页重填；这里只搬「本体能力」——
 * 模型与私有片段进一个组件，现场点位原样换前缀续上（它们本来就在设备上）。
 */

/** 私有能力模型的标题：出现在模型库列表里，迁移后用户按这个名字找到它。 */
export const migrationModelTitle = '存量私有能力'

/**
 * 私有能力模型的键。
 *
 * 后端 `publishModel()` 只做**格式**校验（`^[A-Za-z_][A-Za-z0-9_.-]{0,127}$`），
 * 客户端给的键就是落库的键 —— 这里不派生，直接给一个固定基名并按 `kind` 区分：
 * 同一个租户里产品与设备的私有能力是两批数据，混成一个键会让版本号互相顶。
 */
export function migrationModelKey(kind: 'product' | 'device'): string {
    return kind === 'product' ? 'legacyPrivateProduct' : 'legacyPrivateDevice'
}

/**
 * 新组件的标题：与组件向导 `derivedTitle` 同一条规则 —— **只取物模型标题，不拼协议**。
 *
 * 协议在组件库里是独立一列（按 `driverId` 解析展示名），勾选表与装配明细都并排展示；
 * 写进标题就是同一事实的第二份副本，还会让「组件」列看起来像「协议 · 名字」。
 * 键由服务端按「协议标识-模型键」派生，前端不拼。
 */
export function componentTitleOf(modelTitle: string | undefined): string {
    return (modelTitle ?? '').trim()
}

/**
 * 迁移后新组件应绑哪条现场连接。
 *
 * 存量装配的 `configuration.connectionId`（本体连接）与点位上的 `connectionId`
 * 是两个来源：老数据可能只把连接写在交互绑定上，本体列仍为 `null`；也可能两处
 * 都有且一致。新组件只有一个 `connectionId` 槽位，因此先把两个来源去重：
 *
 * - 只有一个候选 → 直接用它（这就是「点位在 A 上、本体列没填」的存量形态）；
 * - 没有候选 → `null`，由保存侧按「没有点位就不要求连接」的规则处理；
 * - 多于一个候选 → 无法合并成单个组件；必须在发任何写请求**之前**报出来，
 *   否则会给模型库和组件库留下孤儿版本（迁移的全网写失败残留）。
 */
export function migrationConnectionId(input: {
    core: string | null | undefined
    bindings: readonly { connectionId?: string | null }[]
}): { id: string | null; conflict: string[] } {
    const ids = new Set<string>()
    const add = (value: string | null | undefined): void => {
        if (typeof value !== 'string') return
        const trimmed = value.trim()
        if (trimmed.length > 0) ids.add(trimmed)
    }
    add(input.core)
    for (const binding of input.bindings) add(binding.connectionId)
    const unique = [...ids]
    if (unique.length > 1) return { id: null, conflict: unique }
    return { id: unique[0] ?? null, conflict: [] }
}

/**
 * 迁移后组件的模型内容：私有能力并进同一份模型，**只产出一个 `modelId`**。
 *
 * 组件只能引用一条模型版本。存量装配同时带着本体模型与私有能力时，若直接复用
 * 本体模型，第 ⑤ 步清掉 `privateModel` 后那些能力就没有第二处承载了 —— 点位与
 * 动作会因「属性不存在」被保存拒绝，私有能力等于在一个声称「不静默丢」的迁移里
 * 消失。所以两者并存时发布「本体 + 私有」合并后的同一模型键下一版；只有私有
 * 能力时用固定的迁移键；只有本体模型且没有私有能力时原样复用，不刷版本。
 *
 * 合并口径与 `shared/private-model.ts` 的 `composeCoreSections()` 相同：私有在后覆盖。
 * 同名冲突本应在编辑期被拦；这里仍按同一覆盖语义处理，避免生成两段互相覆盖的文档。
 */
export function migrationModelPlan(input: {
    kind: 'device' | 'product'
    core: { id: string; key: string; title: string; document: string } | undefined
    privateSections: SectionBundle
}): { reuseId: string } | { publishKey: string; publishTitle: string; document: string } {
    const { core, privateSections } = input
    const hasPrivate = hasCapabilities(privateSections)
    if (core && !hasPrivate) return { reuseId: core.id }
    const merged = {
        properties: { ...sectionsOf(core?.document).properties, ...privateSections.properties },
        actions: { ...sectionsOf(core?.document).actions, ...privateSections.actions },
        events: { ...sectionsOf(core?.document).events, ...privateSections.events }
    }
    const definitions = Object.fromEntries(
        Object.entries(merged).filter(([, section]) => Object.keys(section).length > 0)
    )
    return {
        publishKey: core?.key ?? migrationModelKey(input.kind),
        // 本体存在时沿用原标题：这是同一模型键的下一版，换标题会让库里的同一条模型认不出。
        publishTitle: core?.title ?? migrationModelTitle,
        document: JSON.stringify({
            '@context': 'https://www.w3.org/2022/wot/td/v1.1',
            '@type': 'tm:ThingModel',
            title: core?.title ?? migrationModelTitle,
            ...definitions
        })
    }
}

/**
 * 把本体的绑定整体搬到新组件实例的前缀下。
 *
 * 点位、动作、事件三张表是扁平的，归属靠键前缀；动作步骤与事件条件里的
 * `propertyKey` 是**另一条**指向属性的引用。只改表项的键而不改这两处引用，
 * 迁移后的草稿会在 `compileAssemblyPlan()` 里以「动作引用的属性尚未绑定」
 * 或「条件引用的属性不可读」失败 —— 迁移看起来成功，保存却整体回滚。
 *
 * 判据只有一条：命中 `protectedPrefixes` 中任一前缀的键属于**已有组件实例**，原样保留；
 * 其余非空键（无前缀）属于本体，搬到新前缀下。调用方把新实例前缀也放进保护集合，
 * 迁移重跑时就不会再叠一层。
 */
export function rekeyCoreBindings(
    input: {
        points: PropertyConfiguration[]
        actions: ActionBinding[]
        events: EventBinding[]
    },
    prefix: string,
    protectedPrefixes: readonly string[]
): void {
    const inScope = (key: string | null | undefined) =>
        typeof key === 'string' &&
        key.length > 0 &&
        protectedPrefixes.every((protectedPrefix) => !key.startsWith(protectedPrefix))
    for (const point of input.points) {
        if (inScope(point.key)) point.key = `${prefix}${point.key}`
    }
    for (const action of input.actions) {
        if (inScope(action.key)) action.key = `${prefix}${action.key}`
        const steps = Array.isArray(action.steps) ? action.steps : []
        for (const step of steps) {
            if (step?.kind === 'DELAY') continue
            if (inScope(step?.propertyKey)) step.propertyKey = `${prefix}${step.propertyKey}`
        }
    }
    for (const event of input.events) {
        if (inScope(event.key)) event.key = `${prefix}${event.key}`
        const condition = event?.condition
        if (condition !== null && condition !== undefined && inScope(condition.propertyKey)) {
            condition.propertyKey = `${prefix}${condition.propertyKey}`
        }
    }
}
