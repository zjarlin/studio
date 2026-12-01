/**
 * 手写的 `getAll`：类方法或模块函数，名字是全量读取式，但实现**没有**转调容器。
 *
 * 「转调容器」按**语法形状**判，不按名字：body 里出现
 *   - `this.ctx.di.getAll(...)` / `root.di.getAll(...)`（`x.di.getAll(...)` 全算）
 *   - 或把 `this.getAll(...)` 委托给另一个同名入口（`PageContributions.find()` 那种）
 * 就认为它已经是容器的薄投影，不报。
 *
 * 与 `HandRolledRegistry.ql` 的分工：那条看「表 + 三件套」，这条看「第二个 getAll 入口」。
 * 两条都为空，才说明全仓的贡献点目录只有容器一张表。
 */
import javascript

bindingset[n]
predicate readAllName(string n) {
  n.regexpMatch("(?i)(getAll|useAll|allEntries)")
}

/** body 里出现了 `某物.di.getAll(...)`（Vue 侧是 `某物.di.useAll(...)`）。 */
predicate readsContainerDi(FunctionExpr body) {
  exists(InvokeExpr call, PropAccess read |
    call.getCallee() = read and
    read.getPropertyName() in ["getAll", "useAll"] and
    exists(PropAccess di | di = read.getBase() and di.getPropertyName() = "di") and
    body.getAChild*() = call
  )
}

/** body 里自调用 `this.getAll(...)`（薄委托，例如 `find()` 调 `this.getAll()`）。 */
predicate delegatesToSelf(FunctionExpr body) {
  exists(InvokeExpr call, PropAccess callee |
    callee = call.getCallee() and
    callee.getPropertyName() in ["getAll", "useAll"] and
    callee.getBase() instanceof ThisExpr and
    body.getAChild*() = call
  )
}

predicate projectsContainer(FunctionExpr body) {
  readsContainerDi(body) or delegatesToSelf(body)
}

/**
 * 排除「表本体的定义处」：桥自己的 `useAll` / `getAll` 就是那张表的读入口，
 * 组合式函数 `useAll()` 是它的 Vue 订阅包装。它们是唯一来源，不是第二张表 ——
 * 一条查询若把它们也报出来，就永远无法用「结果为空」表示干净。
 */
predicate containerOwner(File f) {
  f.getRelativePath().matches("%/cordis-ext/backend/%") or
  f.getRelativePath().matches("%/cordis-ext/frontend/vue.ts")
}

from string kind, string path, int line, string detail
where
  exists(ClassDefinition c, MethodDeclaration m, File f |
    m = c.getAMethod() and
    readAllName(m.getName()) and
    not containerOwner(f) and
    not projectsContainer(m.getBody()) and
    f = c.getFile() and
    path = f.getRelativePath() and
    line = m.getLocation().getStartLine() and
    kind = "手写 getAll（类方法）" and
    detail = c.getName() + "." + m.getName() + "()"
  )
  or
  exists(Function fn, File f |
    readAllName(fn.getName()) and
    not containerOwner(f) and
    fn.getVariable().getScope() instanceof ModuleScope and
    not projectsContainer(fn.getBody()) and
    f = fn.getFile() and
    path = f.getRelativePath() and
    line = fn.getLocation().getStartLine() and
    kind = "手写 getAll（模块函数）" and
    detail = fn.getName() + "()"
  )
select kind, path, line, detail
order by path, line
