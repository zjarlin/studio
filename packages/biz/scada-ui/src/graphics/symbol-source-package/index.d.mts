export * from '../../../../../common/canvas-kernel/src/template/source-package.mjs'
export function compileSourcePackage(sourcePackage: unknown, options: {
  typescript: typeof import('typescript')
  vueRuntime: string
  previewEntry?: string
  previewInputs?: Record<string, unknown>
}): { html: string; entry: string; files: string[]; dependencies: string[] }
