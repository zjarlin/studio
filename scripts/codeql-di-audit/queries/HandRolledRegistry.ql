/**
 * 手写注册表模块：一个文件里同时有 ① 模块级 Map/Set ② `registerX()` 写入口
 * ③ 读取全量的函数 ④ `subscribeX()` 订阅者。
 *
 * 这就是 `LayoutRegistry`（`add()` / `getAll()` / `subscribe()` 三件套）的形状。
 * ④ 是决定性证据：缓存既没有 `register` 也没有订阅者；有订阅者说明消费方要
 * 「跟这张表重建视图」—— 而那件事 `useAll(token)` 已经做了。
 *
 * 按文件去重：同一文件里十个读函数不该刷十行。
 */
import javascript

bindingset[n]
predicate writeName(string n) {
  n.regexpMatch("^(register|add|contribute|install|provide|append)[A-Z].*")
}

bindingset[n]
predicate subscribeName(string n) {
  // `regexpMatch` 是**全文**匹配，每个分支后面都要有 `.*`：
  // 漏掉它的症状是「查询零命中」，而不是报错。
  n.regexpMatch("^(subscribe|on[A-Z]).*")
}

bindingset[n]
predicate readAllName(string n) {
  n.regexpMatch("^(list|getAll|all|resolve[A-Z]|registered[A-Z]|enabled[A-Z]|contributions|slots|snapshot).*")
}

predicate mutableCollection(Expr e) {
  e.(NewExpr).getCalleeName() in ["Map", "Set", "WeakMap", "WeakSet"]
}

predicate moduleTable(File f, string name, int line) {
  exists(VariableDeclarator vd, VarDecl decl |
    vd.getFile() = f and
    mutableCollection(vd.getInit()) and
    decl = vd.getBindingPattern() and
    decl.getVariable().getScope() instanceof ModuleScope and
    name = decl.getName() and
    line = decl.getLocation().getStartLine()
  )
}

predicate moduleFunction(File f, string name) {
  exists(Function fn |
    fn.getFile() = f and
    fn.getVariable().getScope() instanceof ModuleScope and
    name = fn.getName()
  )
}

/**
 * 排除三类「本来就不该用容器」的文件：
 *   - `cordis-ext` 自身：`resolver.ts` 的 `listeners` 就是那张表的订阅者接缝；
 *   - `tests/`、`scripts/`：用例与验收脚本故意手写最小实现；
 *   - 图元沙箱（`canvas-kernel` / `plugin-core`）：没有 Cordis Fiber，也不该为几个端口
 *     把 Inversify 打进每个图元包（见 `createStaticResolver` 的注释）。
 */
predicate exempt(File f) {
  f.getRelativePath().matches("%/cordis-ext/%") or
  f.getRelativePath().matches("%/tests/%") or
  f.getRelativePath().matches("%/scripts/%") or
  f.getRelativePath().matches("%canvas-kernel/%") or
  f.getRelativePath().matches("%plugin-core/%")
}

predicate registryModule(File f) {
  not exempt(f) and
  moduleTable(f, _, _) and
  exists(string n | moduleFunction(f, n) and writeName(n)) and
  exists(string n | moduleFunction(f, n) and readAllName(n)) and
  exists(string n | moduleFunction(f, n) and subscribeName(n))
}

from string path, int line, string detail
where
  exists(File f |
    registryModule(f) and
    path = f.getRelativePath() and
    line = min(int l | moduleTable(f, _, l)) and
    exists(string table, string w, string r, string s |
      table = min(string t | moduleTable(f, t, _)) and
      w = min(string x | moduleFunction(f, x) and writeName(x)) and
      r = min(string x | moduleFunction(f, x) and readAllName(x)) and
      s = min(string x | moduleFunction(f, x) and subscribeName(x))
    |
      detail = table + " :: " + w + " / " + r + " / " + s
    )
  )
select "手写注册表模块", path, line, detail
order by path
