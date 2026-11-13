// 编译器运行在宿主；生成的作者代码只交给现有 sandbox iframe 执行。
import { parse, compileScript, compileTemplate, compileStyle, babelParse, walk } from 'vue/compiler-sfc'
import { validateSourcePackage, resolvePackageImport, SourcePackageError } from '../../../../../common/canvas-kernel/src/template/source-package.mjs'

const fail = (code, file, message, node) => {
  throw new SourcePackageError(code, file, message, node?.loc?.start?.line, node?.loc?.start ? node.loc.start.column + 1 : undefined)
}

function compilerErrors(errors, file) {
  if (errors?.length) {
    const error = errors[0]
    throw new SourcePackageError('COMPILE', file, error.message ?? String(error), error.loc?.start?.line, error.loc?.start?.column)
  }
}

function styleSource(content, file) {
  // 第一阶段只支持内联样式；阻止 CSS 绕过包内依赖解析发起资源加载。
  if (/@import\b|url\s*\(|\\/i.test(content)) {
    fail('CSS', file, '暂不支持 CSS @import、url() 或转义资源路径，请通过 JS 相对导入包内 CSS')
  }
  return content
}

function compileSfc(source, file, id) {
  const { descriptor, errors } = parse(source, { filename: file })
  compilerErrors(errors, file)
  if (!descriptor.template) {
    fail('SFC', file, 'Vue 组件需要 template')
  }
  if (descriptor.customBlocks.length) {
    fail('SFC', file, '暂不支持自定义 SFC 块')
  }
  for (const block of [descriptor.template, descriptor.script, descriptor.scriptSetup, ...descriptor.styles].filter(Boolean)) {
    if (block.src || block.module) {
      fail('SFC', file, '暂不支持 SFC src 或 CSS Modules')
    }
    const allowed = block.type === 'script' ? ['js', 'javascript', 'ts'] : block.type === 'style' ? ['css'] : ['html']
    if (block.lang && !allowed.includes(block.lang)) {
      fail('SFC', file, `不支持 ${block.type} lang=${block.lang}`)
    }
  }
  const originalImports = [descriptor.script, descriptor.scriptSetup].filter(Boolean).flatMap((block) => importsOf(block.content, file))
  const scoped = descriptor.styles.some((style) => style.scoped)
  const compiled = descriptor.script || descriptor.scriptSetup
    ? compileScript(descriptor, { id, genDefaultAs: '__source_component', inlineTemplate: true, isProd: true })
    : { content: 'const __source_component = {};', bindings: {} }
  let code = compiled.content
  if (!descriptor.scriptSetup) {
    const template = compileTemplate({ source: descriptor.template.content, filename: file, id, scoped, isProd: true, compilerOptions: { bindingMetadata: compiled.bindings } })
    compilerErrors(template.errors, file)
    code += `\n${template.code}\n__source_component.render = render;`
  }
  if (scoped) {
    code += `\n__source_component.__scopeId = ${JSON.stringify(id)};`
  }
  code += '\nexport default __source_component;'
  const css = descriptor.styles.map((style) => {
    const result = compileStyle({ source: styleSource(style.content, file), filename: file, id, scoped: !!style.scoped })
    compilerErrors(result.errors, file)
    return result.code
  }).join('\n')
  return { code, css, originalImports }
}

function importsOf(code, file) {
  let ast
  try {
    ast = babelParse(code, { sourceType: 'module', plugins: ['typescript'] })
  } catch (error) {
    throw new SourcePackageError('SYNTAX', file, error.message, error.loc?.line, error.loc ? error.loc.column + 1 : undefined)
  }
  const imports = []
  const functions = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression', 'ObjectMethod', 'ClassMethod', 'ClassPrivateMethod'])
  let functionDepth = 0
  walk(ast, {
    enter(node) {
      if (functions.has(node.type)) {
        functionDepth += 1
      }
      if ((node.type === 'AwaitExpression' || (node.type === 'ForOfStatement' && node.await)) && !functionDepth) {
        fail('MODULE', file, '暂不支持顶层 await', node)
      }
      if (node.type === 'ImportExpression' || (node.type === 'CallExpression' && node.callee.type === 'Import')) {
        fail('IMPORT', file, '不支持动态 import', node)
      }
      if (node.type === 'TSImportEqualsDeclaration' || node.type === 'TSImportType') {
        fail('IMPORT', file, '请使用静态 ES 模块导入', node)
      }
      if ((node.type === 'CallExpression' || node.type === 'NewExpression') && node.callee.type === 'Identifier' && ['require', 'eval', 'Function'].includes(node.callee.name)) {
        fail('EXECUTION', file, '不支持 require、eval 或 Function；作者模块必须静态可解析', node)
      }
      if (['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration'].includes(node.type) && node.source) {
        imports.push({ specifier: node.source.value, node })
      }
    },
    leave(node) {
      if (functions.has(node.type)) {
        functionDepth -= 1
      }
    }
  })
  return imports
}

export function compileSourcePackage(input, options) {
  const sourcePackage = validateSourcePackage(input)
  const ts = options?.typescript
  if (!ts?.transpileModule || !options?.vueRuntime) {
    fail('COMPILER', sourcePackage.entry, '宿主必须提供 TypeScript transpileModule 与固定 Vue runtime 源码')
  }
  const entry = options.previewEntry ?? sourcePackage.entry
  if (!sourcePackage.files.some((file) => file.path === entry && file.path.endsWith('.vue'))) {
    fail('ENTRY', entry, '预览入口必须是包内 Vue SFC')
  }
  const sources = new Map(sourcePackage.files.map((file) => [file.path, file.content]))
  const modules = new Map()
  const active = new Set()
  const css = []
  const runtimes = new Set(['vue'])
  function visit(file) {
    if (active.has(file)) {
      fail('CYCLE', file, '暂不支持循环依赖')
    }
    if (modules.has(file)) {
      return
    }
    active.add(file)
    let code = sources.get(file)
    let style = ''
    let originalImports = []
    if (file.endsWith('.css')) {
      const compiledStyle = compileStyle({ source: styleSource(code, file), filename: file, id: 'source-package' })
      compilerErrors(compiledStyle.errors, file)
      style = compiledStyle.code
      code = ''
    } else if (file.endsWith('.vue')) {
      try {
        const compiled = compileSfc(code, file, `data-v-source-${sourcePackage.files.findIndex((item) => item.path === file)}`)
        code = compiled.code
        style = compiled.css
        originalImports = compiled.originalImports
      } catch (error) {
        if (error instanceof SourcePackageError) {
          throw error
        }
        throw new SourcePackageError('COMPILE', file, error.message)
      }
    }
    const links = Object.create(null)
    for (const { specifier, node } of [...originalImports, ...importsOf(code, file)]) {
      const resolved = resolvePackageImport(sourcePackage, file, specifier)
      links[specifier] = resolved.id
      if (resolved.kind === 'runtime') {
        runtimes.add(resolved.id)
      } else {
        if (resolved.id.endsWith('.css') && (node.type !== 'ImportDeclaration' || node.specifiers.length)) {
          fail('CSS', file, 'CSS 仅支持副作用导入', node)
        }
        visit(resolved.id)
      }
    }
    const result = ts.transpileModule(code, {
      // .mjs 会强制 TypeScript 保留 ESM；工厂统一通过虚拟 .ts 文件生成 CommonJS。
      fileName: file + '.ts',
      compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, esModuleInterop: true, alwaysStrict: true, sourceMap: false },
      reportDiagnostics: true
    })
    const error = result.diagnostics?.find((item) => item.category === ts.DiagnosticCategory.Error)
    if (error) {
      const pos = error.file?.getLineAndCharacterOfPosition(error.start ?? 0)
      throw new SourcePackageError('TYPESCRIPT', file, ts.flattenDiagnosticMessageText(error.messageText, '\n'), pos ? pos.line + 1 : undefined, pos ? pos.character + 1 : undefined)
    }
    modules.set(file, { code: result.outputText, links })
    css.push(style)
    active.delete(file)
  }
  visit(entry)
  const factories = [...modules].map(([file, module]) => `${JSON.stringify(file)}: function(module, exports, require) {\n${module.code}\n}`).join(',\n')
  const links = Object.fromEntries([...modules].map(([file, module]) => [file, module.links]))
  // 每个模块使用静态函数工厂；无 eval、Function、外链模块或动态脚本加载。
  const moduleCode = `const __factories = {${factories}};
const __links = ${JSON.stringify(links)};
const __cache = Object.create(null);
function __load(id) {
  if (id === 'vue') return Vue;
  if (id === 'echarts') return window.echarts;
  if (__cache[id]) return __cache[id].exports;
  const module = { exports: {} };
  __cache[id] = module;
  const factory = __factories[id];
  factory(module, module.exports, specifier => __load(__links[id][specifier]));
  return module.exports;
}
const __component = __load(${JSON.stringify(entry)}).default;`
  const script = `${options.vueRuntime}\n;(() => {\n${moduleCode}
const values = Vue.reactive({ value: 42, quality: 'good', state: 'idle', label: '示例设备', fillFraction: 0.6, ...${JSON.stringify(options.previewInputs ?? {})} });
const app = Vue.createApp({ render: () => Vue.h(__component, { ...values }) });
app.config.errorHandler = error => { document.getElementById('symbol-vue-root').textContent = 'Vue 运行错误：' + error.message; };
app.mount('#symbol-vue-root');
scada.onMessage(message => Object.assign(values, message));
scada.ready();
})();`
  const html = `<style>#symbol-vue-root{width:100%;height:100%}\n${css.join('\n').replace(/<\/style/gi, '<\\/style')}</style>\n<div id="symbol-vue-root"${runtimes.has('echarts') ? ' data-symbol-runtime="echarts"' : ''}></div>\n<script>${script.replace(/<\/script/gi, '<\\/script')}</script>`
  if (new TextEncoder().encode(html).length > 2097152) {
    fail('LIMIT', entry, '编译产物超过 2 MiB；未生成可保存产物')
  }
  return { html, entry, files: [...modules.keys()], dependencies: [...runtimes] }
}
