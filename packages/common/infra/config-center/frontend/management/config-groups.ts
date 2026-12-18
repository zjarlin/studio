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
import { configLabels } from './frontend-config.ts'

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
    id: 'pi',
    label: '智能体 / Pi',
    prefixes: ['PI_'],
  },
  {
    id: 'desktop',
    label: '桌面端安装包',
    prefixes: ['DESKTOP_INSTALLER_'],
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

export { isSensitiveKey } from '../../shared/environment/sensitive.ts'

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
    entry.description.toLowerCase().includes(query) ||
    Boolean(configLabels[entry.key]?.toLowerCase().includes(query))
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
