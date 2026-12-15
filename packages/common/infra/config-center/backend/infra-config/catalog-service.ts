import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB } from '@zjarlin/tgm-ext/backend'
import { z } from 'zod'
import { CONFIG_CENTER_ENV_CATEGORY, type ConfigCenterEntry } from '../../shared/index.ts'
import {
  derivationTable, EnvironmentBooleanSchema, EnvironmentPositiveIntegerSchema,
  mergedSchema, startupOnlyKeysOf, type Env,
} from '../../shared/environment/config.ts'
import { isSensitiveKey } from '../../shared/environment/sensitive.ts'
import type { ConfigCenterDb } from './service.ts'

interface StoredEntry {
  id: string
  key: string
  value: string | null
  remark: string | null
  deletable: unknown
  visible: unknown
}

// 部署脚本用到但不参与运行期校验的公开变量，不遍历整个进程环境。
const DEPLOYMENT_KEYS = [
  'APP_API_PREFIX', 'APP_CATALOG_APPLICATION', 'APP_CONTAINER_PORT', 'APP_PUBLIC_URL',
  'APP_SHORT_NAME', 'API_PROXY_TARGET',
  'VITE_APP_ID', 'VITE_APP_TITLE', 'VITE_API_BASE', 'VITE_API_URL', 'VITE_BASE_PATH',
  'VITE_BASE_URL', 'VITE_CAPTCHA_ENABLED', 'VITE_DATA_MODE', 'VITE_DB_DIALECT',
]

function editorOf(schema: z.ZodType) {
  const field = schema instanceof z.ZodOptional ? schema.unwrap() : schema
  if (field === EnvironmentBooleanSchema) {
    return { kind: 'boolean' as const }
  }
  if (field === EnvironmentPositiveIntegerSchema) {
    return { kind: 'integer' as const }
  }
  if (field instanceof z.ZodEnum) {
    return { options: field.options.map(String) }
  }
  return { kind: 'text' as const }
}

function displayFields(key: string, raw: unknown) {
  const value = String(raw ?? '')
  const masked = isSensitiveKey(key) || key === 'DB_USER' || /:\/\/[^/\s]*@/.test(value)
  return { value: masked ? '' : value, masked, configured: value.length > 0 }
}

@Single()
export class ConfigCatalogService {
  private readonly defaults = new Map<string, ConfigCenterEntry>()

  constructor(@inject(GRM_DB) private readonly db: ConfigCenterDb) {}

  // 只保留覆盖之前的安全投影。删除覆盖后即使尚未重启，也能重新看到部署值。
  captureDefaults(env: Env): void {
    const source = env.source()
    const locked = startupOnlyKeysOf()
    const derived = derivationTable()
    this.defaults.clear()
    for (const [key, field] of Object.entries(mergedSchema().shape)) {
      if (derived.has(key) && !Object.hasOwn(source, key)) {
        continue
      }
      const schema = field as z.ZodType
      const display = displayFields(key, source[key])
      this.defaults.set(key, {
        key, ...display, ...editorOf(schema),
        description: schema.description ?? '',
        required: !schema.safeParse(undefined).success,
        builtin: true, deletable: false,
        readOnly: locked.has(key) || derived.has(key) || display.masked,
      })
    }
    for (const key of DEPLOYMENT_KEYS) {
      if (Object.hasOwn(source, key)) {
        this.defaults.set(key, {
          key, ...displayFields(key, source[key]), description: '', builtin: true,
          readOnly: true, deletable: false,
        })
      }
    }
  }

  async list(): Promise<ConfigCenterEntry[]> {
    const rows = await this.db.queries<StoredEntry>('SystemConfig', [
      'id', 'key', 'value', 'remark', 'deletable', 'visible',
    ]).list({
      filters: [{ kind: 'equals', property: 'category', value: CONFIG_CENTER_ENV_CATEGORY }],
      orders: [{ property: 'id', direction: 'asc' }],
    })
    const entries = new Map(this.defaults)
    const locked = startupOnlyKeysOf()
    for (const row of rows) {
      const key = String(row.key ?? '').trim()
      const base = entries.get(key)
      // 与 listEnv 一致：按 id 升序取首个可见值，空串也是显式覆盖。
      const hidden = row.visible === false || row.visible === 0 || row.visible === '0'
      if (!key || base?.id || row.value == null || hidden) {
        continue
      }
      const ignored = locked.has(key) || DEPLOYMENT_KEYS.includes(key)
      const display = ignored && base ? base : displayFields(key, row.value)
      entries.set(key, {
        ...base, ...display,
        key, id: String(row.id), description: row.remark ?? base?.description ?? '',
        readOnly: ignored || base?.readOnly || Boolean(display.masked),
        deletable: row.deletable === true || row.deletable === 1 || row.deletable === '1',
      })
    }
    return [...entries.values()]
  }
}
