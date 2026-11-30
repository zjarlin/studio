// 从一份 TS/TSX 源码里读出 import / export-from 说明符，并保留行号。
//
// 用 TypeScript 的 AST 而不是正则：注释里写着 `import request from '@ui-kit/http'`
// （仓库里这类「反例注释」很多）不能被当成真实引用，否则门禁天天误报。
import { requireFrom } from '../lib/packages.mjs'

/**
 * 门禁与 `vue-tsc` 必须用同一份 TypeScript。
 *
 * 解析上下文由 `requireFrom` 决定：宿主检出用 `ui/package.json`，studio 单独检出用
 * 它自己的 `package.json`。写死这份候选表会在单独检出时抛出「找不到 typescript」，
 * 而依赖其实装好了 —— 报错方向是错的。
 */
function loadTs(appRoot) {
  try {
    return requireFrom(appRoot)('typescript')
  } catch (error) {
    throw new Error(`找不到 typescript（需要 TS 6 的 JS 编译器 API）：${error instanceof Error ? error.message : String(error)}`)
  }
}

const cache = new Map()
function tsOf(appRoot, injected) {
  if (injected) return injected
  if (!cache.has(appRoot)) cache.set(appRoot, loadTs(appRoot))
  return cache.get(appRoot)
}

/**
 * @param {string} appRoot 应用仓库根
 * @param {string} code 源码片段
 * @param {{ line?: number, file?: string, kind?: 'ts'|'tsx' }} [meta]
 *   `line` 是片段第一行在原文里的行号（1 起）
 * @returns {{ spec: string, line: number, typeOnly: boolean, isReExport: boolean }[]}
 */
export function readImports(appRoot, code, meta = {}) {
  const ts = tsOf(appRoot, meta.ts)
  const kind = meta.kind === 'tsx' ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const source = ts.createSourceFile(meta.file ?? 'module.ts', code, ts.ScriptTarget.Latest, true, kind)
  const baseLine = meta.line ?? 1
  const out = []
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const spec = node.moduleSpecifier
      if (spec && ts.isStringLiteral(spec)) {
        const pos = source.getLineAndCharacterOfPosition(node.getStart(source))
        out.push({
          spec: spec.text,
          line: baseLine + pos.line,
          typeOnly: node.importClause?.isTypeOnly === true || node.isTypeOnly === true,
          isReExport: ts.isExportDeclaration(node)
        })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return out
}

/**
 * 从源码里读出所有「中文注释之外」的调用名，用于识别直接发请求的写法。
 * 只认 `request.get(` / `$http.post(` / `fetch(` 这类，不认字符串与注释里的同名文本。
 */
export function readCallNames(appRoot, code, meta = {}) {
  const ts = tsOf(appRoot, meta.ts)
  const source = ts.createSourceFile(meta.file ?? 'module.ts', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const baseLine = meta.line ?? 1
  const out = []
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression
      const name = callee.getText(source)
      const pos = source.getLineAndCharacterOfPosition(node.getStart(source))
      out.push({ name, line: baseLine + pos.line })
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return out
}
