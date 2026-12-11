/**
 * 配置中心管理页的分组规则（展示层，不落库）。
 *
 * `infra_config.category` 固定是 `env`，它是「这条记录属于运行期环境配置」的筛选条件，
 * 不是用户可见的分类；把它改成「数据库」「认证」会让后端 `listEnv()` 再也读不到这些行。
 * 因此分组只按**键名前缀**在前端派生：同一条记录的分组永远可由键名复算，不需要迁移，
 * 也不会出现「库里的 category 与页面上的分组各说一套」。
 *
 * 新增一组只改这里；认不出的键落进「其它」，不会被隐藏。
 */
import {
  CONFIG_CENTER_BOOTSTRAP_ENV_KEYS,
  type ConfigCenterEntry,
} from '../../shared/index.ts'

/** 一个分组在页面上的形状；`entries` 已按分组顺序与键名排序。 */
export interface ConfigCenterGroupView {
  readonly id: string
  readonly label: string
  readonly entries: readonly ConfigCenterEntry[]
}

/** 分组输入：`query` 同时匹配键名与描述（大小写不敏感）。 */
export interface ConfigCenterGroupOptions {
  readonly query?: string
}

interface ConfigCenterGroupDefinition {
  readonly id: string
  readonly label: string
  /** 键名前缀；命中即归入本组。 */
  readonly prefixes?: readonly string[]
  /** 完整键名；用于 `HOST` / `PORT` 这类没有前缀的键。 */
  readonly keys?: readonly string[]
}

/** 分组顺序就是页面上的展示顺序；`other` 永远最后。 */
const GROUP_DEFINITIONS: readonly (ConfigCenterGroupDefinition & { readonly id: string })[] = [
  {
    id: 'application',
    label: '应用与站点',
    prefixes: ['APP_', 'VITE_', 'OPENAPI_'],
    keys: ['APP_ID', 'APP_NAME', 'APP_TITLE', 'APP_DOMAIN', 'APP_VERSION', 'OPENAPI_DOCS_ENABLED'],
  },
  {
    id: 'network',
    label: '监听与访问',
    keys: ['HOST', 'PORT', 'BACKEND_PORT', 'API_PREFIX', 'CORS_ALLOWED_ORIGINS'],
    prefixes: ['CORS_'],
  },
  {
    id: 'database',
    label: '数据库',
    prefixes: ['DB_', 'DATABASE_', 'SQLITE_'],
  },
  {
    id: 'auth',
    label: '认证与安全',
    prefixes: ['JWT_', 'TOKEN_', 'ADMIN_', 'REST_PERMISSION_'],
  },
  {
    id: 'storage',
    label: '文件与存储',
    prefixes: ['MINIO_', 'STORAGE_'],
  },
  {
    id: 'iot',
    label: 'IoT 采集',
    prefixes: ['IOT_', 'PLC_', 'WORKER_'],
  },
  {
    id: 'tunnel',
    label: '隧道接入',
    prefixes: ['TUNNEL_'],
  },
  {
    id: 'logging',
    label: '日志与诊断',
    prefixes: ['LOG_', 'DEBUG_'],
  },
]

const OTHER_GROUP = { id: 'other', label: '其它' } as const

/**
 * 界面上「只能下次启动生效」的标记来源。
 *
 * 只用 `CONFIG_CENTER_BOOTSTRAP_ENV_KEYS`（宿主引导期键，随前端代码一起发布）：
 * 功能包通过 `registerEnvironment(..., { startupOnly })` 声明的键只在**后端**注册表里，
 * 浏览器加载 `config-center/frontend` 时拿不到那份注册结果，不能假装全量覆盖。
 */
const BOOTSTRAP_ONLY_KEYS: ReadonlySet<string> = new Set(
  Object.values(CONFIG_CENTER_BOOTSTRAP_ENV_KEYS),
)

/** 键名是否属于宿主引导期（连库 / 迁移 / 监听之前就要读到）。 */
export function isBootstrapOnlyKey(key: string): boolean {
  return BOOTSTRAP_ONLY_KEYS.has(key.trim())
}

/**
 * 敏感键的**显示层**判据：命中时默认遮罩值。
 *
 * 这不是权限边界 —— 现有 `/infra/config` 读取接口仍会把值下发到超管浏览器；
 * 遮罩只防止肩窥与截图泄露。真正的权限仍由「仅宿主租户超管可见」与后端接口决定。
 *
 * 判据按 `_` 切段而不是看后缀：`ADMIN_LOGIN_PASSWORD_OVERRIDE`、`MINIO_ACCESS_KEY`
 * 这类键的敏感词在中间，只看结尾会漏。`TOKEN_VALIDATION` 是布尔开关，显式豁免。
 */
/** 末段命中即遮挡：`*_TOKEN` / `*_KEY` / `*_PASSWORD` 都是值。 */
const SENSITIVE_LAST_SEGMENTS: ReadonlySet<string> = new Set([
  'PASSWORD',
  'PASSWD',
  'SECRET',
  'CREDENTIAL',
  'VAULT',
  'TOKEN',
  'KEY',
])

/** 中间段命中即遮挡：这些词出现在中间也说明整条记录是凭证型配置。 */
const SENSITIVE_MIDDLE_SEGMENTS: ReadonlySet<string> = new Set([
  'PASSWORD',
  'PASSWD',
  'SECRET',
  'CREDENTIAL',
])

/**
 * 只看 `_` 分段而不是后缀字符串：
 *
 * - `JWT_ACCESS_TOKEN_DAYS` 的 `TOKEN` 在中间、末段是 `DAYS`（数值），不能遮；
 * - `ADMIN_LOGIN_PASSWORD_OVERRIDE` 的敏感词在中间、末段是 `OVERRIDE`（就是密码），要遮；
 * - `MINIO_ACCESS_KEY` / `TUNNEL_AGENT_TOKEN` 末段命中，要遮。
 */
const SENSITIVE_EXACT_KEYS: ReadonlySet<string> = new Set(['DATABASE_URL'])

/** 值默认遮罩的键（密码、令牌、密钥、含账号口令的连接串）。 */
export function isSensitiveKey(key: string): boolean {
  const normalized = key.trim().toUpperCase()
  if (SENSITIVE_EXACT_KEYS.has(normalized)) return true
  const segments = normalized.split('_')
  const last = segments[segments.length - 1] ?? ''
  if (SENSITIVE_LAST_SEGMENTS.has(last)) return true
  return segments
    .slice(0, -1)
    .some((segment) => SENSITIVE_MIDDLE_SEGMENTS.has(segment))
}

/** 某个键会落进哪个分组 id（保存后切到那一组用）。 */
export function configCenterGroupIdOf(key: string): string {
  return definitionOf(key).id
}

/** 某个键会落进哪个分组（新建 / 编辑时给用户看的预览）。 */
export function groupLabelOf(key: string): string {
  return definitionOf(key).label
}

/** 分组前的匹配：空查询不筛选；命中键名或描述任意一段即保留。 */
function matchesQuery(entry: ConfigCenterEntry, query: string): boolean {
  if (query === '') return true
  return (
    entry.key.toLowerCase().includes(query) ||
    entry.description.toLowerCase().includes(query)
  )
}

function definitionOf(key: string): ConfigCenterGroupDefinition {
  const normalized = key.trim().toUpperCase()
  for (const definition of GROUP_DEFINITIONS) {
    if (definition.keys?.includes(normalized)) return definition
    if (definition.prefixes?.some((prefix) => normalized.startsWith(prefix))) return definition
  }
  return OTHER_GROUP
}

function compareEntries(left: ConfigCenterEntry, right: ConfigCenterEntry): number {
  return left.key.localeCompare(right.key, 'en', { numeric: true, sensitivity: 'base' })
}

/**
 * 把配置行按分组摊平：返回**非空**分组，组内按键名自然排序。
 *
 * 纯函数、不依赖 Vue / Element Plus：管理页与 `node --test` 共用同一份规则。
 */
export function groupConfigCenterEntries(
  entries: readonly ConfigCenterEntry[],
  options: ConfigCenterGroupOptions = {},
): ConfigCenterGroupView[] {
  const query = options.query?.trim().toLowerCase() ?? ''
  const buckets = new Map<string, ConfigCenterEntry[]>()
  for (const entry of entries) {
    if (!matchesQuery(entry, query)) continue
    const { id } = definitionOf(entry.key)
    const bucket = buckets.get(id)
    if (bucket === undefined) {
      buckets.set(id, [entry])
    } else {
      bucket.push(entry)
    }
  }
  const groups: ConfigCenterGroupView[] = []
  for (const definition of [...GROUP_DEFINITIONS, OTHER_GROUP]) {
    const bucket = buckets.get(definition.id)
    if (bucket === undefined || bucket.length === 0) continue
    groups.push({
      id: definition.id,
      label: definition.label,
      entries: [...bucket].sort(compareEntries),
    })
  }
  return groups
}
