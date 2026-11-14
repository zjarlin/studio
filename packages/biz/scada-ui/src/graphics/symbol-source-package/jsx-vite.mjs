import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const resolveCompilerAssert = (source, importer) => {
  if (source !== 'assert' || !importer?.replaceAll('\\', '/').includes('/@babel/helper-module-imports/')) return null
  return require.resolve('assert/')
}

// 只适配官方 Vue JSX 编译器的断言依赖；不把其它 Node 模块或作者包伪装成浏览器 API。
export function sourcePackageJsxCompiler() {
  return {
    name: 'source-package-jsx-compiler',
    enforce: 'pre',
    resolveId: resolveCompilerAssert,
    config() {
      return {
        optimizeDeps: {
          rolldownOptions: {
            plugins: [{ name: 'source-package-jsx-compiler-optimizer', resolveId: resolveCompilerAssert }]
          }
        }
      }
    }
  }
}
