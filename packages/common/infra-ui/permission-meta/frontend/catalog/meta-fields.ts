// `v-meta` 的字段注册表。
//
// 设计取舍：**字段集合是可扩展的，不是白名单。**
// 早期版本把「哪些字段属于页面」写死在采集器里，于是新增一种语义（例如 `mobileScreen`）
// 必须改三处：模板读取、告警文案、配置白名单 —— 而第三方页面包想加自己的字段根本插不进去。
//
// 现在只有一份「内置字段表」（`BUILTIN_META_FIELDS`），它负责两件事：
// 1. 给出字段的**类型**（`boolean` 字段写 `'yes'` 是配置错误，构建期直接报，不静默按 false 处理）；
// 2. 给出**归属**（`icon` / `order` 以后端菜单配置为准，v-meta 只作首次采集的默认值）。
//
// 未登记的字段不是错误：值按字符串原样透传，扩展可以通过 `registerMetaField()` 给它类型与语义，
// 也可以完全不登记、自己在 `CatalogExtension.scanFile` 里读 `fields`。
/** 节点种类：字段的作用域。 */
export type MetaNodeKind = 'page' | 'directory' | 'action'

/** 字段值形态。`v-meta` 只收字面量，所以这里只有三种可静态判定的类型。 */
export type MetaFieldType = 'string' | 'boolean' | 'number'

export interface MetaFieldSpec {
  type: MetaFieldType
  /** 一句话说明，用于告警与文档；不参与任何判定。 */
  summary: string
  /** 作用域；省略表示三类节点都接受。 */
  scope?: readonly MetaNodeKind[]
  /** 属于后端菜单配置（管理员可改），v-meta 里的值只是首次采集的默认值。 */
  backendOwned?: boolean
  /**
   * 属于**组件选项**：正式位置是同文件的 `defineOptions({ … })`，`v-meta` 里只是兼容别名。
   *
   * 判据是「这个字段描述组件本身长什么样，而不是它在菜单树里的位置」：
   * `layout` / `mobileFooter` / `keepAlive` 都是这种 —— 任何拿到组件的代码都能直接读，
   * 不必先跑一遍菜单采集。写在 `v-meta` 里仍然收（存量页面不打断），但会告警。
   */
  componentOwned?: boolean
  /**
   * `string` 字段的枚举取值；写了它就等于「只能这几个字面量」。
   *
   * 没有这一条时 `string` 字段**完全不校验**，`layout: 'fulscreen'` 会一路采进构建产物、
   * 写进路由 `meta`，直到页面渲染成后台壳才被人发现。枚举把这类拼写错误顶到构建期。
   */
  values?: readonly string[]
}

/**
 * 内置字段表。
 *
 * 这里是**默认值**而不是白名单：新增语义时先在这里加一行（拿到类型校验），
 * 第三方包加字段则只需要 `registerMetaField()`，不必改采集器。
 */
export const BUILTIN_META_FIELDS: Readonly<Record<string, MetaFieldSpec>> = {
  // ---- 身份与归属 ----
  name: { type: 'string', summary: '菜单显示名（页面/目录必填；按钮可省略，取插槽文案）' },
  desc: { type: 'string', summary: '区域/组件的说明文字，只进元树，不进菜单' },
  group: { type: 'string', summary: '`parentName` 的旧别名' },
  page: { type: 'string', summary: '显式声明页面锚点（锚点不在模板最外层时才需要）' },
  directory: { type: 'boolean', summary: '声明虚拟目录节点（可以写在任意文件里）' },
  componentName: { type: 'string', summary: '路由记录名的旧写法；现在由 defineOptions({ name }) 推导' },

  // ---- 父级与 URL ----
  parentName: { type: 'string', summary: '父目录的中文名；只写它就会自动建目录（URL 取页面所在的文件夹名）' },
  // 逃生口而不是常规写法：目录 URL 现在取页面所在的文件夹名（`mobile/` → `/mobile`），
  // 只有「想保住历史地址」或「一个中文目录跨两棵文件夹树」才需要钉。
  parent: { type: 'string', summary: '父目录的绝对 URL；只在文件夹名表达不出想要的目录地址时才写' },
  path: { type: 'string', summary: '页面/目录的绝对 URL；省略时按文件位置推导' },

  // ---- 运行期开关 ----
  hidden: {
    type: 'boolean',
    summary:
      '不进侧栏菜单（hidden 页面仍保留路由）。它只是**建菜单时的默认值**；' +
      '建成后由「视图管理 → 导航栏显示」（`system_menu.visible`）决定，管理员可以再打开',
  },
  button: { type: 'boolean', summary: 'false = 不自动采集本页按钮（手写 v-meta 的按钮照采）' },
  permission: { type: 'string', summary: '进入该页面/目录所需的权限码' },
  keepAlive: {
    type: 'boolean',
    summary: 'false = 页面不参与 KeepAlive 缓存。正式位置是同文件 defineOptions({ keepAlive })',
    componentOwned: true,
  },

  // ---- 布局 ----
  layout: {
    type: 'string',
    summary:
      '这一页渲染在哪个壳：admin（后台侧栏 + 页签）| mobile（现场页）| fullscreen（整页，无壳）。' +
      '正式位置是同文件 defineOptions({ layout })',
    scope: ['page'],
    values: ['admin', 'mobile', 'fullscreen'],
    componentOwned: true,
  },
  mobileScreen: {
    type: 'boolean',
    summary: '`defineOptions({ layout: \'mobile\' })` 的旧写法，等价；新页面请写 layout',
    scope: ['page'],
    componentOwned: true,
  },
  mobileFooter: {
    type: 'boolean',
    summary:
      'true = 显示移动业务壳底栏；未声明或 false = 隐藏。正式位置是同文件 defineOptions({ mobileFooter })',
    scope: ['page'],
    componentOwned: true,
  },

  // ---- 后端菜单配置 ----
  icon: { type: 'string', summary: '菜单图标；以后端菜单配置为准，v-meta 只作首扫默认值', backendOwned: true },
  order: { type: 'number', summary: '排序；以后端菜单配置为准，v-meta 只作首扫默认值', backendOwned: true },
}

/**
 * 字段注册表：内置字段 + 扩展注册的字段。
 *
 * 进程级单例。第三方页面包在自己的 `di` / `pages.ts` 顶层调用 `registerMetaField()` 即可，
 * 采集发生在构建期、晚于模块求值，所以不需要额外的注册时机。
 */
export class MetaFieldRegistry {
  private readonly specs = new Map<string, MetaFieldSpec>()

  constructor(initial: Readonly<Record<string, MetaFieldSpec>> = {}) {
    for (const [name, spec] of Object.entries(initial)) this.specs.set(name, spec)
  }

  /** 覆盖或新增一个字段；同名时以后注册的为准（扩展可以收紧内置字段的作用域）。 */
  register(name: string, spec: MetaFieldSpec): this {
    if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) {
      throw new Error(`v-meta 字段名必须是标识符：${name}`)
    }
    this.specs.set(name, spec)
    return this
  }

  get(name: string): MetaFieldSpec | undefined {
    return this.specs.get(name)
  }

  has(name: string): boolean {
    return this.specs.has(name)
  }

  names(): string[] {
    return [...this.specs.keys()]
  }

  /** 内置字段名（用于告警文案里的建议清单，不含扩展注册的字段）。 */
  builtinNames(): string[] {
    return Object.keys(BUILTIN_META_FIELDS)
  }
}

const registry = new MetaFieldRegistry(BUILTIN_META_FIELDS)

/** 当前字段注册表（进程级单例）。 */
export function metaFields(): MetaFieldRegistry {
  return registry
}

/** 扩展入口：给一个自定义 `v-meta` 字段登记类型与语义。 */
export function registerMetaField(name: string, spec: MetaFieldSpec): void {
  registry.register(name, spec)
}

/**
 * 按注册表校验一个节点的字段值。
 *
 * 未登记的字段**不报错**：值原样透传（扩展可能自己解释它）。这里只拦「登记过但类型不对」，
 * 因为那种错误一定是用错了字段，静默按默认值处理会把配置错误变成线上行为差异。
 */
export function validateMetaFields(
  fields: Record<string, string>,
  where: string,
  /** 当前节点种类；用来判定 `scope` 是否命中。 */
  kind: MetaNodeKind,
  describe: () => string,
): void {
  for (const [key, value] of Object.entries(fields)) {
    const spec = registry.get(key)
    if (spec === undefined) continue
    if (spec.scope !== undefined && !spec.scope.includes(kind)) {
      throw new Error(
        `${where}: v-meta 的 \`${key}\` 只对 ${spec.scope.join(' / ')} 有意义（${spec.summary}）：${describe()}`,
      )
    }
    if (spec.type === 'boolean' && value !== 'true' && value !== 'false') {
      throw new Error(
        `${where}: v-meta 的 \`${key}\` 是布尔字段，只能写 true / false，当前是 ${JSON.stringify(value)}：${describe()}`,
      )
    }
    if (spec.type === 'number' && !/^-?\d+$/.test(value)) {
      throw new Error(
        `${where}: v-meta 的 \`${key}\` 是整数字段，当前是 ${JSON.stringify(value)}：${describe()}`,
      )
    }
    if (spec.values !== undefined && !spec.values.includes(value)) {
      throw new Error(
        `${where}: v-meta 的 \`${key}\` 只能写 ${spec.values.map((item) => `'${item}'`).join(' / ')}，` +
          `当前是 ${JSON.stringify(value)}：${describe()}`,
      )
    }
  }
}

/** 读布尔字段：只认注册表里的布尔字段，其余返回 undefined。 */
export function metaBoolean(fields: Record<string, string>, key: string): boolean | undefined {
  const spec = registry.get(key)
  if (spec?.type !== 'boolean') return undefined
  const value = fields[key]
  if (value === undefined) return undefined
  return value === 'true'
}
