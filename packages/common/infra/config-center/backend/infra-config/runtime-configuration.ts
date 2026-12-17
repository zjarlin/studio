import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB } from '@zjarlin/tgm-ext/backend'
import { LRUCache } from 'lru-cache'
import type { ConfigCenterDb } from './service.ts'

/**
 * `infra_config` 的**模型名**（`tgm-ext` 的 `db.modelNamed()` 口径，不是表名）。
 *
 * 用模型名而不是 import 实体常量：本模块只要「名字 + 已注册的属性」，
 * 实体注册是宿主的责任（`registerGrmModels()` 从 `SYSTEM_ENTITIES` 建模型）。
 * 名字打错会在第一次查询时报 `tgm-ext: 模型 "X" 没有对应的描述符` —— 可诊断的失败，
 * 比「回一个空对象、前端标题回落成构建期默认值」好定位。
 */
const CONFIG_MODEL = 'SystemConfig'

/** UI 运行期配置在 `infra_config.category` 里的取值。 */
const UI_CATEGORY = 'ui'
const CONFIG_CACHE_TTL_MS = 5_000

/**
 * 读回的行形状：键名**就是模型属性名**。
 *
 * 迁移前这里是 `addSelect('c.key', 'configKey')`，于是行键是 `configKey` —— 那是
 * 「别名由调用方随手起」的产物。`db.queries()` 的投影键恒等于属性名（这是它能把
 * 「属性名 → 列名 + 要不要 CAST」这套规则收在一处的代价），所以行键是 `key`。
 * 下游只在这一层用键名，回到 `Object.fromEntries` 时用的仍是 `infra_config.config_key`
 * 的值，所以响应逐键不变。
 */
interface RuntimeConfigurationRow {
  readonly key: string
  readonly value: string
}

/**
 * 读取管理库中公开给浏览器的 UI 运行期配置。
 *
 * ## 为什么在 `config-center`，而不是宿主
 *
 * 它读的是 `infra_config` 的 `category = 'ui'` 行，而「这张表怎么读、哪一列是键」
 * 都是配置中心的领域知识；宿主只该决定「这条端点什么时候开、缓存多久、以什么
 * HTTP 形状返回」。本包已经有一个读同一张表的 `DatabaseConfigCenter`
 * （`category = env`），读侧收窄成同一个 `ConfigCenterDb`，不再维护第二套查询。
 *
 * ## 解码规则
 *
 * 迁移前的行为逐字保留：`true` / `false` / `null` 是字面量，以 `{` 或 `[` 开头按
 * JSON 解析，其余原样当字符串 —— 所以标题不会被误解析成数字。解码规则是
 * **契约**（前端 `normalize` 依赖它），不是实现细节。
 */
@Single()
export class RuntimeConfigurationService {
  private readonly cache = new LRUCache<string, Readonly<Record<string, unknown>>>({
    max: 1,
    ttl: CONFIG_CACHE_TTL_MS,
  })

  constructor(@inject(GRM_DB) private readonly db: ConfigCenterDb) {}

  async read(): Promise<Readonly<Record<string, unknown>>> {
    const cached = this.cache.get(UI_CATEGORY)
    if (cached !== undefined) {
      return cached
    }
    const rows: readonly RuntimeConfigurationRow[] = await this.db
      .queries<RuntimeConfigurationRow>(CONFIG_MODEL, ['key', 'value'])
      .list({
        // `category = 'ui'` 走判据而不是 `where` 回调：它是**字面常量**，不是租户列那种
        // 要按上下文拼的表达式。走判据的另一个好处是属性名在端口入口就按描述符校验过。
        filters: [{ kind: 'equals', property: 'category', value: UI_CATEGORY }],
        // 与迁移前的 `ORDER BY id` 同序：`Object.fromEntries` 的键序是「首次出现顺序」，
        // 前端拿到的对象键顺序会直接反映在这里，改成别的排序列会让既有快照逐键漂移。
        orders: [{ property: 'id', direction: 'asc' }],
      })

    const configuration = Object.freeze(Object.fromEntries(
      rows
        .filter((row) => row.key.trim().length > 0)
        .map((row) => [row.key, decodeRuntimeConfigurationValue(row.value)]),
    ))
    this.cache.set(UI_CATEGORY, configuration)
    return configuration
  }
}

/** 按运行期配置约定把数据库文本解码成 JSON 标量或容器。 */
export function decodeRuntimeConfigurationValue(raw: string): unknown {
  const trimmed = raw.trim()
  if (trimmed === 'true') return true
  if (trimmed === 'false') return false
  if (trimmed === 'null') return null
  if (trimmed.length === 0 || !['{', '['].includes(trimmed[0] ?? '')) return raw

  try {
    return JSON.parse(trimmed) as unknown
  } catch {
    return raw
  }
}
