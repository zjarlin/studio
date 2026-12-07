/**
 * 设备 Thing Description 导出：`GET /iot/device/assembly/description?id=`。
 *
 * 复刻 Kotlin `ThingDescriptionService.describe()` + `ThingDescriptions.create()`：
 * 以有效物模型为骨架，逐条补 `forms`，绑定只在装配中真实配置的能力，
 * 再写入 id/title/security/links；产品模板按 Kotlin 语义拒绝。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { platformError, rawResponse } from '@zjarlin/platform-http-contract/shared'
import type { AssemblyConfiguration } from '../../shared/assembly.ts'
import { AssemblyViewService } from './assembly-view-service.ts'
import { compileAssemblyPlan } from './assembly-plan.ts'
import { EffectiveModelService } from './effective-model-service.ts'

const SECTIONS = [
  ['properties', 'PROPERTY'],
  ['actions', 'ACTION'],
  ['events', 'EVENT'],
] as const

type Section = typeof SECTIONS[number][0]

/** 只需要读连接；实际查询由两个已有服务承担。 */
@Single()
export class ThingDescriptionService {
  constructor(
    @inject(AssemblyViewService) private readonly views: AssemblyViewService,
    @inject(EffectiveModelService) private readonly effective: EffectiveModelService,
  ) {}

  async describe(
    kind: 'device' | 'product',
    id: string,
    tenantId: string | null,
    baseUrl: string,
  ): Promise<Record<string, unknown>> {
    if (kind !== 'device') {
      throw platformError('validation', '产品请导出物模型，设备实例才能导出 Thing Description')
    }
    const view = await this.views.view(kind, id, tenantId)
    // Kotlin `ThingDescriptionService.describe()` 的**第二步**是 `reader.plan(view)`，
    // 它在生成文档之前先把「这台设备到底有没有可用装配」判掉：
    // `require(configuration.core != null || configuration.components.isNotEmpty())`。
    // 少了这一步，空装配在这里会凭空得到一份只有骨架的 TD（200），而 JVM 是
    // `400 设备尚未配置物模型` —— 前端会把这份空 TD 当成「导出成功」。
    compileAssemblyPlan(view)
    const document = JSON.parse(await this.effective.document(kind, id, tenantId)) as Record<string, unknown>
    const configuration = view.configuration

    for (const [section, interactionKind] of SECTIONS) {
      const definitions = asRecord(document[section])
      if (definitions === null) continue
      for (const [key, value] of Object.entries(definitions)) {
        const schema = asRecord(value)
        if (schema === null) continue
        const bound = isBound(configuration, section, key, interactionKind)
        if (!bound) {
          delete definitions[key]
          continue
        }
        const operations = operationsOf(section, configuration, key)
        const href = `${baseUrl}/thing/${section}/${encodeURIComponent(key)}?id=${encodeURIComponent(id)}`
        const form: Record<string, unknown> = {
          href,
          contentType: section === 'events' ? 'text/event-stream' : 'application/json',
          op: operations,
        }
        if (section === 'events') form.subprotocol = 'sse'
        if (section === 'properties') {
          const point = configuration.properties.find((item) => item.key === key)
          if (point !== undefined) {
            schema.readOnly = !point.writeAddress
            schema.writeOnly = !point.readAddress
          }
        }
        schema.forms = [form]
      }
      if (Object.keys(definitions).length === 0) delete document[section]
    }

    document.id = `urn:iot:device:${view.nodeId}`
    document.securityDefinitions = { bearer: { scheme: 'bearer', format: 'jwt', in: 'header' } }
    document.security = ['bearer']
    delete document['tm:optional']
    // `document` 是 `Record<string, unknown>`：读回来的 `document.links` 只有
    // `unknown`，所以先建局部量再判空、再写回 —— 直接读 `document.links.length`
    // 是 TS18046。
    const links = view.models.map((model) => ({
      href: `urn:iot:model:${model.id}`,
      rel: 'type',
      title: `${model.title} v${model.version}`,
    }))
    if (links.length === 0) delete document.links
    else document.links = links
    return rawResponse(JSON.stringify(document), 'application/td+json; charset=utf-8')
  }
}

// -------------------------------------------------------------------- 工具

function isBound(
  configuration: AssemblyConfiguration,
  section: Section,
  key: string,
  interactionKind: 'PROPERTY' | 'ACTION' | 'EVENT',
): boolean {
  if (interactionKind === 'PROPERTY') return configuration.properties.some((item) => item.key === key)
  if (interactionKind === 'ACTION') return configuration.actions.some((item) => item.key === key)
  return configuration.events.some((item) => item.key === key)
}

function operationsOf(
  section: Section,
  configuration: AssemblyConfiguration,
  key: string,
): readonly string[] {
  if (section === 'properties') {
    const point = configuration.properties.find((item) => item.key === key)
    if (point === undefined) return []
    return [
      ...(point.readAddress ? ['readproperty'] : []),
      ...(point.writeAddress ? ['writeproperty'] : []),
    ]
  }
  return section === 'actions' ? ['invokeaction'] : ['subscribeevent']
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}
