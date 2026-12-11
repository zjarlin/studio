/**
 * 循环里 `bindInstance(...)`。
 *
 * `bindInstance` 的语义是**替换**（先 `unbind` 同一 token 再绑），所以它在循环里
 * 用等于「期望追加、实际覆盖」：`getAll` 读回时只剩最后一条，而类型检查全绿。
 *
 * 实测症状：`ui/src/host/routing/index.ts` 以前用
 * `for (const page of catalogPages.values()) ctx.di.bindInstance(Page, page)` 装构建期
 * 页面，N 个页面只剩 1 个 —— 除最后一页外，菜单点进去都 404。改用 `contribute()`。
 *
 * 单值端口不要放进循环；多实现目录用 `contribute()`。
 */
import javascript

predicate bindCall(InvokeExpr call, string name) {
  call.getCalleeName() in ["bindInstance", "bindClass"] and
  name = call.getCalleeName()
}

/** 调用处在某个循环体内。 */
predicate inLoop(InvokeExpr call) {
  exists(Stmt loop |
    (loop instanceof ForOfStmt or loop instanceof ForInStmt or loop instanceof ForStmt) and
    loop.getAChild*() = call
  )
  or
  exists(InvokeExpr each | each.getCalleeName() in ["forEach", "map"] | each.getAChild*() = call)
}

/** 测试与验收脚本不是交付物：`tests/` 里会用 `bindInstance` 演示「替换语义」本身。 */
predicate deliverable(File f) {
  not f.getRelativePath().matches("%/tests/%") and
  not f.getRelativePath().matches("%/scripts/%") and
  not f.getBaseName().matches("%.test.%")
}

from string path, int line, string name
where
  exists(InvokeExpr call, File f |
    bindCall(call, name) and inLoop(call) and f = call.getFile() and
    deliverable(f) and
    line = call.getLocation().getStartLine() and
    path = f.getRelativePath()
  )
select "循环内 bindInstance", path, line,
  name + "(...) 在循环里：同一 token 会互相替换，getAll 只剩最后一条；多实现目录请用 contribute()"
order by path, line
