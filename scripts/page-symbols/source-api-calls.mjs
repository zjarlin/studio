const REQUEST_METHODS = new Set(['get', 'put', 'post', 'postOriginal', 'patch', 'delete', 'download', 'upload'])

/**
 * `scada.invokeApi` 与 `scada.uploadApi` 是源码图元直接访问宿主接口库的入口。
 * 静态 code 才能与资产精确对应；动态 code 单列为阻塞项，不能猜成某条已登记接口。
 */
export function extractSourceInvokeApiCalls(ts, source, fileName = 'source.ts') {
  const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true)
  const calls = []
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const name = node.expression.name.text
      const receiver = node.expression.expression.getText(sourceFile)
      if (['invokeApi', 'uploadApi'].includes(name) && /(?:^|\.)scada$/.test(receiver)) {
        const first = node.arguments[0]
        const literal = first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first))
          ? first.text
          : null
        calls.push({
          offset: node.getStart(sourceFile),
          call: node.getText(sourceFile),
          method: name === 'uploadApi' ? 'UPLOAD' : 'INVOKE',
          receiver,
          assetCode: literal,
          status: literal ? 'direct-invoke-code' : 'dynamic-invoke-code',
          blockers: literal ? [] : [`dynamic-invoke-code:${fileName}:${node.getStart(sourceFile)}`]
        })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return calls.sort((left, right) => left.offset - right.offset)
}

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
