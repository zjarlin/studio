import { transform } from '@babel/standalone'
import vueJsx from '@vue/babel-plugin-jsx'
import { SourcePackageError } from '../../../../../common/canvas-kernel/src/template/source-package.mjs'

// 宿主懒加载正式 Babel 与 Vue JSX 插件；这里只转换 AST，不执行作者模块。
export function transformVueJsx(code, filename) {
  const result = transform(code, { filename, configFile: false, babelrc: false, plugins: [vueJsx] })
  if (typeof result.code !== 'string') throw new SourcePackageError('JSX', filename, 'Vue JSX 编译器未返回代码')
  return result.code
}
