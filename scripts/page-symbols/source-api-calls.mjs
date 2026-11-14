const REQUEST_METHODS = new Set(['get', 'put', 'post', 'postOriginal', 'patch', 'delete', 'download', 'upload'])

/**
 * 从当前源码重新提取请求调用。静态 manifest 只描述不可变基线；显式源码覆盖
 * 会改变调用位置与参数，生成计划必须跟随当前覆盖文件，否则会把旧调用写回切片。
 */
export function extractSourceApiCalls(ts, source, fileName = 'source.ts') {
  const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true)
  const calls = []
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text
      const receiver = node.expression.expression.getText(sourceFile)
      if (REQUEST_METHODS.has(method) && /request|http|axios|client/i.test(receiver)) {
        calls.push({
          offset: node.getStart(sourceFile),
          call: node.getText(sourceFile),
          method: method.toLowerCase(),
          receiver
        })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return calls.sort((left, right) => left.offset - right.offset)
}
