export interface RegistrationProblem {
  code: string
  severity: 'error' | 'warning' | 'info'
  column?: string
  message: string
}
export interface RegistrationColumn {
  name: string
  dataType: string
  nullable: boolean
  default: string | null
  primary: boolean
  generated: boolean
  generatedAlways: boolean
}
export interface Draft {
  code: string
  definition: Record<string, unknown>
  schema: { table: string; columns: RegistrationColumn[] }
  excluded: string[]
  problems: RegistrationProblem[]
}
export interface RegistrableTable {
  table: string; code?: string; registered: boolean; registrable: boolean
  reason?: string; columnCount: number; keyColumn?: string
}

/** 四个权限位，值是被授予的那个权限串（空串 = 不提供该操作）。 */
export type PermissionKey = 'read' | 'create' | 'update' | 'delete'
export type Permissions = Record<PermissionKey, string>

export interface RegistrationState {
  tables: RegistrableTable[]; loading: boolean; error: string
  table: string; draft: Draft | null; draftLoading: boolean; draftError: string
  code: string
  /**
   * 表单里那四个权限点。
   *
   * 它不是「草案的回显」而是**唯一来源**：草案给的是空串（不猜业务决定），
   * 用户在表单里填的那份随 `register()` 一起提交（见 `withPermissions`）。
   * 少了这一位，照草案登记出来的资源在清单与菜单里都看不见（空权限 = 永远拒绝）。
   */
  permissions: Permissions
  /** 正在编辑哪一条**已有**登记（空串 = 不在编辑模式，`register()` 走新建）。 */
  editing: string
  /** 编辑模式下那份原始 definition（保存时的基线，非权限字段原样带上）。 */
  editingDefinition: Record<string, unknown> | null
  registering: boolean
}

export function submitBlockerOf(problems: RegistrationProblem[] | undefined): RegistrationProblem | undefined
export function definitionOf(draft: Draft | null, code: string): Record<string, unknown>
export function codeProblemOf(code: string): string | undefined

/** 四个权限位，顺序与表单、definition 对齐。 */
export const PERMISSION_KEYS: readonly PermissionKey[]

export function emptyPermissions(): Permissions

/**
 * 现有 definition 里的权限点 → 表单初值。
 *
 * 半份 / 类型不对的登记也会补齐成四个字符串：表单绑的是四个固定字段，
 * 少一个绑不上 `v-model`，那个输入框会变成不受控的。
 */
export function permissionsOf(definition: unknown): Permissions

/** 把表单上的权限点写回 definition（**表单是唯一来源**，草案那份只当初值）。 */
export function withPermissions(definition: unknown, permissions: Permissions | Partial<Permissions> | undefined): Record<string, unknown>

/**
 * 只填了一部分时的提示，返回已填的那几个键；全空或全填返回 `undefined`。
 *
 * 只提示、不挡：只读与只写资源都是合法的，挡下来会变成「前端判据比后端严」。
 */
export function partialPermissionsHint(permissions: Permissions | Partial<Permissions> | undefined): PermissionKey[] | undefined

export function initialRegistrationState(): RegistrationState
export function createRegistrationController(
  service: import('../shared/index.ts').RuntimeRegistrationService,
  state: RegistrationState,
  messages?: Record<string, string>
): {
  loadTables(): Promise<void>
  selectTable(table: string): Promise<void>
  register(): Promise<boolean>
  unregister(code?: string): Promise<boolean>
  /**
   * 读回一条**已有**登记的 definition 填进表单。
   *
   * 这条是「登记成功但看不见」那一格的出口：权限点全空的登记不会出现在侧边菜单里，
   * 所以「去数据页的元数据对话框里改」那条补救路径在用户最需要它时不可达。
   */
  editRegistered(code: string): Promise<boolean>
  /** 把表单那份写回已有登记。 */
  saveRegisteredDefinition(): Promise<boolean>
  /** 退出编辑模式（只清本地状态，不发请求）。 */
  cancelEditing(): void
  /**
   * 编码变化时同步那四位仍是草案占位的权限点前缀。
   *
   * 实现一直在 `registration-controller.mjs` 里（页面 `@update:model-value` 直接调它），
   * 只是这份声明漏了一条 —— 症状是页面报 TS2339「renameCode 不存在于控制器上」。
   */
  renameCode(code: string): void
}
