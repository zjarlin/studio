// 宿主侧按需编译。内核只消费 HTML；Vue 与 SFC 编译器都由宿主提供。
import {
  parse,
  compileScript,
  compileTemplate,
  compileStyle,
  babelParse,
  MagicString,
  walk
} from 'vue/compiler-sfc'
import runtime from 'vue/dist/vue.runtime.global.prod.js?raw'

function fail(errors) {
  if (errors.length)
    throw new Error(errors.map((error) => error.message ?? String(error)).join('\n'))
}

// 用 AST 改写宿主提供的静态运行时导入，字符串、注释与别名均保持原意。
// 只开放 Vue 与 ECharts 两份固定依赖，不允许图元直接加载任意 npm 包。
function sandboxModule(code, dependencies) {
  const ast = babelParse(code, { sourceType: 'module' })
  const output = new MagicString(code)
  walk(ast, {
    enter(node) {
      if (
        node.type === 'ImportExpression' ||
        (node.type === 'CallExpression' && node.callee.type === 'Import')
      ) {
        throw new Error('Vue 图元不支持动态 import；请把依赖代码内联')
      }
    }
  })
  for (const node of ast.program.body) {
    if (node.type === 'ImportDeclaration') {
      if (!['vue', 'echarts'].includes(node.source.value)) {
        throw new Error(`Vue 图元仅支持从 vue 或 echarts 导入，不能加载 ${node.source.value}`)
      }
      dependencies.add(node.source.value)
      if (node.source.value === 'echarts') {
        const imports = node.specifiers.map((item) => {
          if (item.type === 'ImportNamespaceSpecifier' || item.type === 'ImportDefaultSpecifier') {
            return `const ${item.local.name} = window.echarts;`
          }
          throw new Error('ECharts 请使用 `import * as echarts from \'echarts\'`')
        })
        output.overwrite(node.start, node.end, imports.join('\n'))
        continue
      }
      const imports = node.specifiers.map((item) =>
        item.type === 'ImportNamespaceSpecifier'
          ? `const ${item.local.name} = Vue;`
          : item.type === 'ImportSpecifier'
            ? `const ${item.local.name} = Vue[${JSON.stringify(item.imported.name ?? item.imported.value)}];`
            : (() => {
                throw new Error('请使用 Vue 的具名导入或 import * as Vue')
              })()
      )
      output.overwrite(node.start, node.end, imports.join('\n'))
    } else if (
      node.type === 'ExportNamedDeclaration' &&
      node.declaration?.type === 'FunctionDeclaration' &&
      node.declaration.id?.name === 'render'
    ) {
      output.remove(node.start, node.declaration.start)
    } else if (node.type.startsWith('Export')) {
      throw new Error('Vue 图元不支持额外模块导出')
    }
  }
  return output.toString()
}

function inlineScript(code) {
  // HTML raw-text 结束标签即使出现在 JS 字符串内也会结束 script。
  return code.replace(/<\/script/gi, '<\\/script')
}

export function compileVueSymbol(source) {
  const { descriptor, errors } = parse(source, { filename: 'Symbol.vue' })
  fail(errors)
  if (!descriptor.template) throw new Error('Vue 图元需要 <template>')
  if (descriptor.customBlocks.length) throw new Error('Vue 图元不支持自定义 SFC 块')
  for (const block of [
    descriptor.template,
    descriptor.script,
    descriptor.scriptSetup,
    ...descriptor.styles
  ].filter(Boolean)) {
    if (block.src) throw new Error('Vue 图元不能引用 src 文件，请内联源码')
    if (block.lang && !['html', 'js', 'javascript', 'css'].includes(block.lang)) {
      throw new Error(`Vue 图元暂不支持 lang="${block.lang}"；请粘贴 JavaScript / CSS 版本`)
    }
    if (block.module) throw new Error('Vue 图元暂不支持 CSS Modules，请使用 scoped 样式')
  }
  const id = 'data-v-symbol'
  const scoped = descriptor.styles.some((style) => style.scoped)
  const compiled =
    descriptor.script || descriptor.scriptSetup
      ? compileScript(descriptor, {
          id,
          genDefaultAs: '__symbol',
          inlineTemplate: true,
          isProd: true
        })
      : { content: 'const __symbol = {};', bindings: {} }
  const dependencies = new Set()
  let component = sandboxModule(compiled.content, dependencies)
  if (!descriptor.scriptSetup) {
    const template = compileTemplate({
      source: descriptor.template.content,
      filename: 'Symbol.vue',
      id,
      scoped,
      isProd: true,
      compilerOptions: { bindingMetadata: compiled.bindings }
    })
    fail(template.errors)
    component += `\n${sandboxModule(template.code, dependencies)}\n__symbol.render = render;`
  }
  if (scoped) component += `\n__symbol.__scopeId = ${JSON.stringify(id)};`
  const styles = descriptor.styles
    .map((style) => {
      const result = compileStyle({
        source: style.content,
        filename: 'Symbol.vue',
        id,
        scoped: !!style.scoped
      })
      fail(result.errors)
      return result.code
    })
    .join('\n')
  // 单独的闭包防止用户变量与挂载代码冲突；无需 eval / Function / 外链模块。
  const bootstrap = `
${runtime}
;(() => {
  const component = (() => {
${component}
    return __symbol;
  })();
  const values = Vue.reactive({ value: 42, quality: 'good', state: 'idle', label: '示例设备', fillFraction: 0.6 });
  const app = Vue.createApp({ render: () => Vue.h(component, { ...values }) });
  app.config.errorHandler = error => {
    document.getElementById('symbol-vue-root').textContent = 'Vue 运行错误：' + error.message;
  };
  app.mount('#symbol-vue-root');
  scada.onMessage(message => Object.assign(values, message));
  scada.ready();
})();`
  return `<style>#symbol-vue-root{width:100%;height:100%}\n${styles}</style>
<div id="symbol-vue-root"${dependencies.has('echarts') ? ' data-symbol-runtime="echarts"' : ''}></div>
<script>${inlineScript(bootstrap)}</script>`
}
