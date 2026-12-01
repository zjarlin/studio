/**
 * 「零代码登记」页的纯逻辑：表清单 → 草案 → 落库 → 撤销。
 *
 * 为什么单独一个 `.mjs` 而不是塞进 `controller.mjs`：那一份管的是**已登记资源**的
 * 增删改查，这一份管的是**登记本身**。两者的失败面完全不同（前者的错误来自数据，
 * 后者的错误来自「这份登记写错了」），合成一份会让「哪一条判据在哪个阶段跑」
 * 变得要读完整文件才知道。
 *
 * 与 `controller.mjs` 同一套分层：只认 `RuntimeRegistrationService` 契约，
 * 于是它能在应用里跑（HTTP 实现），也能在测试桩上跑（不造 HTTP 客户端）。
 */

/** 一份草案能不能提交：有 `error` 就不能，`warning` 提醒但不挡。 */
export function submitBlockerOf(problems) {
  if (!Array.isArray(problems)) return undefined
  return problems.find((problem) => problem && problem.severity === 'error')
}

/**
 * 草案 → 可提交的 `definition`。
 *
 * `code` 用表单里那个（允许与表名不同：同一张表登记两条用途不同的资源是合法需求，
 * 例如「只读视图」与「全字段」）。别的字段原样带上 —— 这一层**不裁剪**任何东西：
 * 裁掉一个字段而不说，用户会在提交后发现「我填的权限点没了」。
 */
export function definitionOf(draft, code) {
  const trimmed = typeof code === 'string' ? code.trim() : ''
  const base = draft && typeof draft.definition === 'object' && draft.definition !== null ? draft.definition : {}
  return { ...base, ...(trimmed.length > 0 ? { code: trimmed } : {}) }
}

/**
 * 资源编码的**形状**判据（只是形状，服务端仍会校验冲突与表名）。
 *
 * 只挡「空」与「空白」：别的都交给后端 —— 前端的第二份判据一旦比后端严，
 * 用户就会撞上「页面上填不进去、curl 却可以」，而那种差异没有任何地方能查。
 */
export function codeProblemOf(code) {
  const value = typeof code === 'string' ? code.trim() : ''
  if (value.length === 0) return 'code'
  return undefined
}

/**
 * 表单里那四个权限点（`read` / `create` / `update` / `delete`）。
 *
 * ## 为什么它必须是表单字段，而不是「登记完再去改 JSON」
 *
 * 草案把四个权限点**故意**留成空串（`registration.ts:247` —— 猜一个 `code:read`
 * 会让一张表默认对所有人开放）。而空串在 `allowed()` 里是「永远拒绝」：
 *
 * ```
 * 登记 200  →  GET /runtime-crud/resources 里没有它  →  侧边菜单里也没有
 *            →  GET /runtime-crud/{code}/metadata  →  403
 * ```
 *
 * 于是「照草案登记」的默认结果是**页面上看不见这张表**，而补救路径原本是
 * 「用 `runtime_resource` 的数据页编辑 definition 那段 JSON」—— 一条只在
 * **代码里**存在的路径（`RuntimeCrud.vue` 有，登记页没有），用户撞上之后必须
 * 知道去另一个页面的对话框里手改 JSON 才能把权限点填上。
 *
 * 这与第三十四轮缺陷 10 是同一个形状：**后端做完了，界面上没有入口**。
 * 所以权限点从「JSON 里的四个键」提升成「表单上的四个输入」——
 * 用户不需要知道 `definition.permissions` 这个名字。
 *
 * ## 为什么四个键的值是 `string` 而不是 `boolean`
 *
 * 权限点是**被授予的那个串**（`iot_notify_group:read`），不是「开/关」。
 * 判据只看长度是否为 0（`allowed()` 的第一句），所以空串 = 不提供该操作。
 */
export const PERMISSION_KEYS = ['read', 'create', 'update', 'delete']

/** 表单里的权限输入（与 `definition.permissions` 同形，值一律是字符串）。 */
export function emptyPermissions() {
  return { read: '', create: '', update: '', delete: '' }
}

/**
 * 现有 definition 里的权限点 → 表单初值。
 *
 * 不是「有就有、没有就空」那么简单：登记里的 `permissions` 可能是**半份**
 * （人工改过、或早期版本写的），缺的那个键必须补成空串 —— 表单绑的是四个
 * 固定字段，少一个绑不上 `v-model`，页面上那个输入框会变成不受控的。
 */
export function permissionsOf(definition) {
  const permissions = emptyPermissions()
  const raw = definition && typeof definition === 'object' && definition !== null ? definition.permissions : undefined
  if (raw === null || typeof raw !== 'object') return permissions
  for (const key of PERMISSION_KEYS) {
    const value = raw[key]
    permissions[key] = typeof value === 'string' ? value : ''
  }
  return permissions
}

/**
 * 把表单上的权限点写回 definition。
 *
 * 独立一个函数（而不是在 `definitionOf()` 里顺手改）是为了让「谁覆盖谁」显式：
 * 表单永远是**唯一**的权限来源，草案里那份只作为初值读一次。否则「草案给了空串、
 * 用户填了值」这种情况取决于两个对象的合并顺序 —— 而合并顺序是读不出来的。
 */
export function withPermissions(definition, permissions) {
  const base = definition && typeof definition === 'object' && definition !== null ? definition : {}
  const normalized = emptyPermissions()
  for (const key of PERMISSION_KEYS) {
    const value = permissions && typeof permissions === 'object' ? permissions[key] : undefined
    normalized[key] = typeof value === 'string' ? value.trim() : ''
  }
  return { ...base, permissions: normalized }
}

/**
 * 权限点填了「一半」时的提示。
 *
 * 只提示、不挡：只给读权限（没有写）是**完全合法**的只读资源，而只给写不给读
 * 同样是合法的（写接口的回包本来就只给主键）。挡下来会变成「第二个判据比后端严」，
 * 那种差异没有任何地方能查。
 */
export function partialPermissionsHint(permissions) {
  const filled = PERMISSION_KEYS.filter((key) => {
    const value = permissions && typeof permissions === 'object' ? permissions[key] : undefined
    return typeof value === 'string' && value.trim().length > 0
  })
  if (filled.length === 0 || filled.length === PERMISSION_KEYS.length) return undefined
  return filled
}

export const initialRegistrationState = () => ({
  tables: [], loading: false, error: '',
  /** 当前选中的表名。 */
  table: '', draft: null, draftLoading: false, draftError: '',
  /** 表单里那份资源编码（默认与表名一致）。 */
  code: '',
  /**
   * 表单里那四个权限点（初值取草案里那份，现在得到的是 `<code>:<动作>` 占位）。
   *
   * 与 `placeholderCode` 一起决定「编码改了要不要跟着改前缀」：只有值还是
   * `<placeholderCode>:<动作>` 的那几位才算「草案给的那份」，见 `renameCode()`。
   */
  permissions: emptyPermissions(),
  /** 当前这套占位权限点属于哪个编码（空串 = 当前没有占位来源）。 */
  placeholderCode: '',
  /** 正在编辑哪一条**已有**登记（空串 = 不在编辑模式，走 `register()`）。 */
  editing: '',
  /** 编辑模式下那份原始 definition（`saveRegisteredDefinition` 的基线）。 */
  editingDefinition: null,
  registering: false,
})

/**
 * 建控制器。`messages` 是本地化文案（`registration` / `failed` / `conflict`）。
 */
export function createRegistrationController(service, state, messages = {}) {
  const fail = (error) => (error instanceof Error ? error.message : (messages.failed ?? 'failed'))
  let draftRevision = 0

  async function loadTables() {
    state.loading = true
    state.error = ''
    try {
      state.tables = await service.listTables()
    } catch (error) {
      state.error = fail(error)
    } finally {
      state.loading = false
    }
  }

  /**
   * 取一张表的草案。
   *
   * 代数（`draftRevision`）是必要的：用户在清单里连点两张表时，先发的那个响应
   * 可能后到 —— 于是表单显示的是 A 表的列、而 `table` 是 B。这与 `controller.mjs`
   * 的 `resourceRevision` 是同一个理由。
   */
  async function selectTable(table) {
    const revision = ++draftRevision
    state.table = table
    state.draft = null
    state.draftError = ''
    // 换表必须立刻清掉上一张表的权限点：不清的话「点 A 表 → 填权限 → 点 B 表」会让
    // B 表带着 A 表的权限点提交，而 B 表的 code 已经换了 —— 那一串权限点指向的是
    // 一个不存在的资源前缀，登记成功但谁也进不去。
    state.permissions = emptyPermissions()
    state.placeholderCode = ''
    // 换表就离开「编辑已有登记」模式：那条 definition 属于**上一条**登记，
    // 带着它去保存会把 A 的字段写进 B（编码已换、字段还是 A 的）。
    state.editing = ''
    state.editingDefinition = null
    if (table.length === 0) { state.draftLoading = false; return }
    state.draftLoading = true
    try {
      const draft = await service.draft(table)
      if (revision !== draftRevision) return
      state.draft = draft
      state.code = draft.code
      state.permissions = permissionsOf(draft.definition)
      // 记下这套占位权限点属于哪个编码：`renameCode()` 靠它判「这一位还是草案给的吗」。
      // 编辑已有登记时**不**设它（那份权限点是登记里存的，不是草案现生成的）。
      state.placeholderCode = draft.code
    } catch (error) {
      if (revision === draftRevision) state.draftError = fail(error)
    } finally {
      if (revision === draftRevision) state.draftLoading = false
    }
  }

  /** 提交草案。成功后把清单刷新一遍 —— 用户要看的是「它现在是已登记」。 */
  async function register() {
    const blocker = submitBlockerOf(state.draft?.problems)
    if (blocker) { state.draftError = blocker.message; return false }
    const problem = codeProblemOf(state.code)
    if (problem) { state.draftError = messages.codeRequired ?? problem; return false }
    state.registering = true
    state.draftError = ''
    try {
      // 权限点由表单覆盖（见 `withPermissions` 的注释：表单是唯一来源）。
      await service.register(
        state.code.trim(),
        withPermissions(definitionOf(state.draft, state.code), state.permissions),
      )
      await loadTables()
      return true
    } catch (error) {
      // 冲突（编码已被占用）是最常见的一次失败，它必须能读：`conflict` 是本地化前缀，
      // 后面接服务端原文 —— 只显示服务端原文会让用户不知道自己在哪一步。
      state.draftError = `${messages.conflict ?? 'conflict'}：${fail(error)}`
      return false
    } finally {
      state.registering = false
    }
  }

  /**
   * 把一条**已登记**资源的 definition 读回来，填进当前表单。
   *
   * ## 这条补的是「登记成功但看不见」这一格的出口
   *
   * 权限点全空的登记会从 `/resources` 与侧边菜单里消失（`allowed()` 对空串恒 false），
   * 于是「去数据页的元数据对话框里填权限点」那条路径在**用户最需要它的时候不可达** ——
   * 一张没有菜单项的表，没有可以点进去的数据页。
   *
   * 读回来之后用户就在同一个表单里改：权限点、编码、列白名单。返回 `false` 表示
   * 读失败或登记里那份 JSON 坏了（`state.draftError` 给原因，不是静默不动）。
   */
  async function editRegistered(code) {
    const trimmed = typeof code === 'string' ? code.trim() : ''
    if (trimmed.length === 0) { state.draftError = messages.codeRequired ?? 'code'; return false }
    state.registering = true
    state.draftError = ''
    try {
      const record = await service.definition(trimmed)
      if (record?.code !== trimmed || typeof record.definition !== 'string') {
        state.draftError = messages.metadataMissing ?? 'metadataMissing'
        return false
      }
      let parsed
      try {
        parsed = JSON.parse(record.definition)
      } catch (error) {
        // 登记里的 JSON 坏了（人工改过、或早期版本写的）：说出是**语法**错了，
        // 而不是让 undefined 继续往下走变成「读取失败」。
        state.draftError = `${messages.metadataInvalid ?? 'metadataInvalid'}：${fail(error)}`
        return false
      }
      if (parsed === null || typeof parsed !== 'object') {
        state.draftError = messages.metadataInvalid ?? 'metadataInvalid'
        return false
      }
      state.editing = trimmed
      state.code = trimmed
      state.permissions = permissionsOf(parsed)
      // 编辑模式下的权限点是**登记里存的**，不是草案占位 —— 改编码时不能顺手改它们
      // （那会把一条真实在用的权限点改成别的名字）。
      state.placeholderCode = ''
      state.editingDefinition = parsed
      return true
    } catch (error) {
      state.draftError = fail(error)
      return false
    } finally {
      state.registering = false
    }
  }

  /**
   * 把表单里那份写回**已有**登记。
   *
   * 与 `register()` 分开是因为失败面不同：`register` 撞的是「编码已存在」，
   * 这里撞的是「那条登记刚刚被别人删了」—— 后者的正确处理是重新读一遍清单，
   * 而不是让用户以为是自己填错了。
   */
  async function saveRegisteredDefinition() {
    const code = typeof state.code === 'string' ? state.code.trim() : ''
    if (code.length === 0) { state.draftError = messages.codeRequired ?? 'code'; return false }
    state.registering = true
    state.draftError = ''
    try {
      const base = state.editingDefinition ?? state.draft?.definition ?? {}
      await service.saveDefinition(code, withPermissions(definitionOf({ definition: base }, code), state.permissions))
      await loadTables()
      state.editing = ''
      state.editingDefinition = null
      return true
    } catch (error) {
      state.draftError = `${messages.saveFailed ?? 'saveFailed'}：${fail(error)}`
      return false
    } finally {
      state.registering = false
    }
  }

    /**
   * 表单里那个编码被改了 —— 把**草案给的占位权限点**跟着改。
   *
   * ## 不改会怎样（本轮实测）
   *
   * 草案缺省给的是 `<code>:read` 四条（后端 `placeholderPermissionsOf()`），而
   * `state.code` 是可编辑的。用户把 `zz_probe` 改成 `order_record` 之后如果权限点
   * 留在旧前缀上，提交出来的登记是：
   *
   * ```
   * definition.code        = "order_record"
   * definition.permissions = {"read": "zz_probe:read", ...}   ← 指向不存在的资源
   * ```
   *
   * 它**不会**报错（超管带 `*:*`，登记、列表、增删改查全绿）—— 只有真给某个角色
   * 配这条权限的时候才会发现「这个串跟我以为的资源名对不上」。
   *
   * ## 为什么是「跟着改」而不是「清空」
   *
   * 清空 = 四个空串 = 谁都进不去（`allowed()` 对空串恒假）。那等于把
   * `permissions-empty` 那个缺陷从另一头重新引入一遍。
   *
   * ## 为什么只改「还是占位形状」的那几位
   *
   * 用户手工换成 `system:order:query` 这种名字，是「我就是要用这个名字」的意思 ——
   * 覆盖它会把用户的输入吃掉。判据是**形状**：这一位的值恰好等于
   * `<旧编码>:<这一位自己的动作>` 才算「还是草案给的那份」。这个判据不需要额外
   * 存一份「草案原值」，也不会把用户改过的值误判成占位。
   */
  function renameCode(code) {
    const previous = typeof state.placeholderCode === 'string' ? state.placeholderCode : ''
    const next = typeof code === 'string' ? code.trim() : ''
    if (next.length === 0) return
    const permissions = state.permissions && typeof state.permissions === 'object' ? state.permissions : {}
    const renamed = emptyPermissions()
    for (const key of PERMISSION_KEYS) {
      const value = typeof permissions[key] === 'string' ? permissions[key] : ''
      renamed[key] = previous.length > 0 && value === `${previous}:${key}` ? `${next}:${key}` : value
    }
    state.permissions = renamed
    state.placeholderCode = next
  }

  /** 退出「编辑已有登记」模式（不动服务端）。 */
  function cancelEditing() {
    state.editing = ''
    state.editingDefinition = null
    state.draftError = ''
  }

  /** 撤销一条登记。`code` 缺省是当前表单里那个。 */
  async function unregister(code) {
    const target = typeof code === 'string' && code.length > 0 ? code : state.code.trim()
    if (target.length === 0) return false
    state.registering = true
    state.error = ''
    try {
      await service.unregister(target)
      await loadTables()
      return true
    } catch (error) {
      state.error = fail(error)
      return false
    } finally {
      state.registering = false
    }
  }

  return {
    loadTables, selectTable, register, unregister,
    editRegistered, saveRegisteredDefinition, cancelEditing, renameCode,
  }
}
