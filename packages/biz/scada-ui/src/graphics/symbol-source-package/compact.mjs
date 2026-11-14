import { transform } from '@babel/standalone'

// 只用官方 AST codegen 收紧排版；保留全部注释（含 license）、标识符与表达式，不摇树或 mangle。
export function compactModule(code, filename) {
  const result = transform(code, {
    filename,
    configFile: false,
    babelrc: false,
    sourceType: 'script',
    compact: true,
    comments: true,
    parserOpts: { allowReturnOutsideFunction: true }
  })
  if (typeof result.code !== 'string') throw new Error(`AST 紧凑输出失败：${filename}`)
  return result.code
}
