/**
 * 同一 token 在**多个文件**里各自 `bindInstance`。
 *
 * 这是上一个查询的跨文件版本：后装配的那个会解掉先装配的那条，谁生效取决于装载顺序。
 * 每一组都值得人工确认是「覆盖」（单值端口，合法）还是「追加」（该用 `contribute()`）。
 *
 * 排除 `test/`、`tests/` 与 `scripts/`：测试与夹具故意用同一个 token 覆盖宿主实现
 * （`ui/test/package-di.test.ts` 就是拿 `HOST_REQUEST_CLIENT` 换掉宿主的网络实现）。
 */
import javascript

predicate bindCall(InvokeExpr call, string token, File f) {
  call.getCalleeName() in ["bindInstance", "bindClass"] and
  token = call.getArgument(0).toString() and
  f = call.getFile() and
  not f.getRelativePath().matches("%/test/%") and
  not f.getRelativePath().matches("%/tests/%") and
  not f.getRelativePath().matches("%/scripts/%") and
  not f.getBaseName().matches("%.test.%")
}

from string token, int files, string paths
where
  exists(string t |
    files = strictcount(File f | bindCall(_, t, f)) and
    files > 1 and
    token = t
  |
    paths = strictconcat(string p | exists(File f | bindCall(_, token, f) and p = f.getRelativePath()) | p, " | ")
  )
select "跨文件同 token 绑定", token, files, paths
order by files desc, token
