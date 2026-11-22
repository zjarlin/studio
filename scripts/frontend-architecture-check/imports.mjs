// 从一份 TS/TSX 源码里读出 import / export-from 说明符，并保留行号。
//
// 用 TypeScript 的 AST 而不是正则：注释里写着 `import request from '@ui-kit/http'`
// （仓库里这类「反例注释」很多）不能被当成真实引用，否则门禁天天误报。
import { join } from 'node:path'
import { createRequire } from 'node:module'

/** 门禁与 `vue-tsc` 必须用同一份 TypeScript；优先宿主 `ui/`，其次 studio 自己。 */
function loadTs(appRoot) {
  for (const base of [join(appRoot, 'ui'), join(appRoot, 'studio')]) {
    try {
      return createRequire(join(base, 'package.json'))('typescript')
    } catch {
      // 换下一个候选。
    }
  }
  throw new Error('找不到 typescript：需要先安装 ui 或 studio 的依赖')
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
