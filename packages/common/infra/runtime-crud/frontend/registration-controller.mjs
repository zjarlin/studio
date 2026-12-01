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

export const initialRegistrationState = () => ({
  tables: [], loading: false, error: '',
  /** 当前选中的表名。 */
  table: '', draft: null, draftLoading: false, draftError: '',
  /** 表单里那份资源编码（默认与表名一致）。 */
  code: '', registering: false,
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
    if (table.length === 0) { state.draftLoading = false; return }
    state.draftLoading = true
    try {
      const draft = await service.draft(table)
      if (revision !== draftRevision) return
      state.draft = draft
      state.code = draft.code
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
      await service.register(state.code.trim(), definitionOf(state.draft, state.code))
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

  return { loadTables, selectTable, register, unregister }
}
