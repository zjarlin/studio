import { evaluateFbd, advanceSfc } from './control-logic.mjs'
import { controlBlockRegistry, controlVariableIds, validateControlDocument } from './control-assets.mjs'
import { parse, run, tokenize, BUILTIN_CONSTANTS, BUILTIN_FUNCTIONS } from './script.mjs'
import { validateDashboard, dashboardScreenIds, dashboardVariableIds } from './dashboard.mjs'

const reserved = new Set(['__proto__', 'constructor', 'prototype', '__result', ...Object.keys(BUILTIN_CONSTANTS), ...Object.keys(BUILTIN_FUNCTIONS)])
const identifier = (value) => typeof value === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(value) && !reserved.has(value) && tokenize(value)[0]?.type === 'ident'

function program(resource) {
  const source = resource.kind === 'FUNCTION' ? resource.content.body : `__result = ${resource.content.expression}`
  if (typeof source !== 'string' || source.length > 16400) throw new Error('表达式或函数体过长')
  const ast = parse(source)
  if (resource.kind !== 'FUNCTION' && (ast.body.length !== 1 || ast.body[0].type !== 'assign' || ast.body[0].target.name !== '__result')) {
    throw new Error('计算变量只能包含一个表达式')
  }
  return ast
}

function inspect(resource) {
  const ast = program(resource)
  const local = new Set(resource.kind === 'FUNCTION' ? [...resource.content.params, resource.code] : ['__result'])
  const names = new Set()
  const calls = new Set()
  const visit = (node) => {
    if (!node || typeof node !== 'object') return
    if (node.type === 'member') throw new Error('租户变量和函数只接受基本类型，不支持对象成员访问')
    if (node.type === 'assign') local.add(node.target.name)
    if (node.type === 'dim') local.add(node.name)
    if (node.type === 'for') local.add(node.variable)
    if (node.type === 'ident') names.add(node.name)
    if (node.type === 'call') calls.add(node.callee)
    Object.values(node).forEach((value) => Array.isArray(value) ? value.forEach(visit) : visit(value))
  }
  visit(ast)
  return {
    ast,
    variables: [...names].filter((name) => !local.has(name) && !Object.hasOwn(BUILTIN_CONSTANTS, name)),
    functions: [...calls].filter((name) => !Object.hasOwn(BUILTIN_FUNCTIONS, name))
  }
}

/**
 * 脚本的引用分析：解析整段源码，按同一份语法收集「不是局部变量/常量」的标识符与函数调用。
 * 局部来源包括赋值目标、dim、for 变量、标签，以及内置常量；字符串字面量不参与。
 * 语法错误原样抛出，由调用方决定是报错还是忽略。
 */
export function scriptReferences(asset) {
  const source = asset?.content?.source
  if (typeof source !== 'string' || source.trim() === '') {
    throw new Error('脚本源码不能为空')
  }
  const ast = parse(source)
  const local = new Set()
  const names = new Set()
  const calls = new Set()
  const visit = (node) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) {
      node.forEach(visit)
      return
    }
    switch (node.type) {
      case 'assign':
        // 先取右侧引用，再把左侧登记为局部变量（形如 a = a + 1 时 a 仍是引用）。
        visit(node.value)
        if (node.target?.type === 'ident') local.add(node.target.name)
        else visit(node.target)
        return
      case 'dim':
        local.add(node.name)
        return
      case 'for':
        local.add(node.variable)
        break
      case 'label':
        local.add(node.name)
        return
      case 'ident':
        names.add(node.name)
        return
      case 'call':
        calls.add(node.callee)
        break
    }
    Object.values(node).forEach(visit)
  }
  visit(ast)
  return {
    variables: [...names].filter((name) => !local.has(name) && !Object.hasOwn(BUILTIN_CONSTANTS, name)),
    functions: [...calls].filter((name) => !Object.hasOwn(BUILTIN_FUNCTIONS, name))
  }
}

function flowScriptCodes(asset) {
  return [...new Set((asset.content.nodes ?? [])
    .filter((node) => node.type === 'SCRIPT')
    .map((node) => node.config?.scriptCode))]
}

const API_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'])
const API_HEADER = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/
const API_PLACEHOLDER = /\{\{\s*([A-Za-z_][A-Za-z0-9_.-]{0,63})\s*\}\}/g
const API_FORBIDDEN_HEADERS = new Set([
  'host', 'content-length', 'connection', 'upgrade', 'transfer-encoding', 'expect'
])

/**
 * 接口资产：Postman 式的「方法 + URL + 头 + 体」配方，只存声明，不含凭据。
 * URL/请求体里的 {{name}} 由运行态变量替换；浏览器与 JVM 共用同一份形状规则。
 */
export function validateApiContent(content) {
  if (!content || typeof content !== 'object' || Array.isArray(content)) throw new Error('接口内容应为对象')
  const allowed = new Set(['method', 'url', 'headers', 'body', 'description', 'transport', 'params', 'data', 'responseType', 'requestType', 'logic', 'folderId'])
  if (Object.keys(content).some((key) => !allowed.has(key))) throw new Error('接口内容包含未支持字段')
  if (!API_METHODS.has(content.method)) throw new Error('接口方法只支持 GET、POST、PUT、PATCH、DELETE 或 HEAD')
  if (typeof content.url !== 'string' || !content.url.trim() || content.url.length > 2048) {
    throw new Error('接口地址需要 1 至 2048 个字符')
  }
  // 调用逻辑（TypeScript）与「方法 + URL」并存：接口仍然先发自己的请求，
  // 逻辑负责把响应加工成变量表，必要时再链式调用别的接口。
  if ('logic' in content) validateApiLogic(content.logic)
  const transport = content.transport ?? 'external'
  if (!['external', 'host'].includes(transport)) throw new Error('接口 transport 只支持 external 或 host')
  if (transport === 'host') {
    validateHostApiContent(content)
    return true
  }
  if ('params' in content || 'data' in content || 'responseType' in content || 'requestType' in content) throw new Error('外部接口不支持宿主 params/data/responseType/requestType 声明')
  const sample = content.url.replace(API_PLACEHOLDER, 'x')
  let url
  try {
    url = new URL(sample)
  } catch {
    throw new Error('接口地址格式不正确')
  }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password || url.hash) {
    throw new Error('接口地址必须是无凭据、无片段的 HTTP(S) URL')
  }
  if (content.headers != null) {
    if (typeof content.headers !== 'object' || Array.isArray(content.headers)) throw new Error('接口请求头应为对象')
    const entries = Object.entries(content.headers)
    if (entries.length > 32) throw new Error('接口请求头最多 32 项')
    for (const [name, value] of entries) {
      if (!API_HEADER.test(name) || API_FORBIDDEN_HEADERS.has(name.toLowerCase())) {
        throw new Error(`接口请求头名称不合法：${name}`)
      }
      if (typeof value !== 'string' || value.length > 2000 || /[\r\n]/.test(value)) {
        throw new Error(`接口请求头 ${name} 的值不合法`)
      }
    }
  }
  if (content.body != null) {
    if (typeof content.body !== 'string' || content.body.length > 65536) throw new Error('接口请求体不能超过 64 KiB')
    if (['GET', 'HEAD'].includes(content.method) && content.body.trim()) throw new Error('GET/HEAD 接口不能配置请求体')
  }
  if (content.description != null) {
    if (typeof content.description !== 'string' || content.description.length > 200) throw new Error('接口说明不能超过 200 个字符')
  }
  return true
}

/**
 * 调用逻辑的形状：只存 TypeScript 源码，不存凭据、不存运行结果。
 * 与 logic.mjs 的 parseApiLogic 同一套上限；两份实现必须逐字一致（有对照测试）。
 */
export function validateApiLogic(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('调用逻辑应为对象')
  if (Object.keys(value).some((key) => !['language', 'source'].includes(key))) throw new Error('调用逻辑包含未支持字段')
  if (value.language !== 'ts') throw new Error('调用逻辑只支持 TypeScript')
  const source = typeof value.source === 'string' ? value.source.trim() : ''
  if (!source) throw new Error('调用逻辑源码不能为空')
  if (source.length > 16384) throw new Error('调用逻辑不能超过 16384 个字符')
}

/** 宿主声明只保存纯 JSON 参数模板，不接受作者覆盖认证、租户或客户端配置。 */
export function validateHostApiContent(content) {
  if ('responseType' in content && !['json', 'blob'].includes(content.responseType)) throw new Error('宿主响应只支持 json 或 blob')
  if (content.responseType === 'blob' && content.method !== 'GET') throw new Error('下载接口只支持 GET')
  const responseType = 'responseType' in content ? content.responseType : 'json'
  if (!['json', 'blob'].includes(responseType)) throw new Error('宿主接口 responseType 只支持 json 或 blob')
  if (responseType === 'blob' && content.method !== 'GET') throw new Error('宿主文件下载只支持 GET')
  const requestType = 'requestType' in content ? content.requestType : 'json'
  if (!['json', 'multipart'].includes(requestType)) throw new Error('宿主接口 requestType 只支持 json 或 multipart')
  if (requestType === 'multipart' && (content.method !== 'POST' || 'data' in content || responseType !== 'json')) throw new Error('宿主文件上传只支持 POST、JSON响应且不能配置data模板')
  const sample = content.url.replace(API_PLACEHOLDER, 'x')
  const path = sample.split('?')[0]
  if (!sample.startsWith('/') || sample.startsWith('//') || /[\\\s#\x00-\x1f]/.test(sample) ||
      /%(?:2f|5c|2e|25|00)/i.test(path) || path.split('/').some((part) => part === '.' || part === '..')) {
    throw new Error('宿主接口必须使用安全的根相对路径')
  }
  if ('headers' in content || 'body' in content) throw new Error('宿主接口不能配置请求头或原始请求体')
  if (['GET', 'HEAD'].includes(content.method) && 'data' in content) throw new Error('GET/HEAD 接口不能配置请求体')
  if (content.description != null && (typeof content.description !== 'string' || content.description.length > 200)) throw new Error('接口说明不能超过 200 个字符')
  const check = (item, depth = 0) => {
    if (depth > 16) throw new Error('接口参数模板层级过深')
    if (item === null || ['string', 'boolean'].includes(typeof item) || (typeof item === 'number' && Number.isFinite(item))) return
    if (!item || typeof item !== 'object' || (!Array.isArray(item) && ![Object.prototype, null].includes(Object.getPrototypeOf(item)))) throw new Error('接口参数模板必须是 JSON')
    for (const [key, value] of Object.entries(item)) {
      if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error('接口参数模板包含保留字段')
      check(value, depth + 1)
    }
  }
  for (const key of ['params', 'data']) {
    if (!(key in content)) continue
    check(content[key])
    if (JSON.stringify(content[key]).length > 65536) throw new Error('接口参数模板不能超过 64 KiB')
  }
}

export function validateResource(resource, assets = []) {
  if (!resource) throw new Error('请输入有效且非保留的资产标识')
  // 大屏标识与画面一致，允许连字符；引用必须落在当前租户的资产上。
  if (resource.kind === 'DASHBOARD') {
    if (typeof resource.code !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(resource.code) || reserved.has(resource.code)) {
      throw new Error('请输入有效且非保留的大屏标识')
    }
    const dashboard = validateDashboard(resource.content)
    const variables = new Set(assets.filter((asset) => asset.kind === 'VARIABLE').map((asset) => asset.id))
    for (const id of dashboardVariableIds(dashboard)) {
      if (!variables.has(id)) throw new Error(`大屏引用的变量不存在：${id}`)
    }
    const screens = new Set(assets.filter((asset) => asset.kind === 'SCREEN').map((asset) => asset.code))
    for (const code of dashboardScreenIds(dashboard)) {
      if (!screens.has(code)) throw new Error(`大屏引用的画面不存在：${code}`)
    }
    return true
  }
  if (!identifier(resource.code)) throw new Error('请输入有效且非保留的资产标识')
  if (resource.kind === 'CONTROL_LOGIC') {
    validateControlDocument(resource.content)
    const ids = new Set(assets.filter((asset) => asset.kind === 'VARIABLE').map((asset) => asset.id))
    for (const id of controlVariableIds(resource.content)) {
      if (!ids.has(id)) throw new Error(`控制逻辑变量不存在：${id}`)
    }
    return true
  }
  if (resource.kind === 'API') {
    validateApiContent(resource.content)
    return true
  }
  if (resource.kind === 'SYMBOL') {
    if (!resource.code.startsWith('custom_')) throw new Error('项目图元标识必须以 custom_ 开头')
    return true
  }
  if (resource.kind === 'FUNCTION') {
    if (!Array.isArray(resource.content.params) || !resource.content.params.every(identifier)) throw new Error('函数参数应为有效标识符')
    validateParamTypes(resource.content)
  } else if (resource.kind === 'SCRIPT') {
    // 语法必须在保存前通过：引用分析依赖它，坏语法会让守卫无法判断。
    scriptReferences(resource)
    return true
  } else if (resource.kind !== 'VARIABLE') {
    throw new Error('只能保存画面、变量、函数和大屏')
  }
  if (resource.kind === 'VARIABLE') validateVariableScaling(resource.content)
  if (resource.kind === 'VARIABLE' && resource.content.source === 'API') {
    validateVariableApi(resource, assets)
    return true
  }
  if (resource.kind === 'VARIABLE' && resource.content.source !== 'EXPRESSION') return true
  const references = inspect(resource)
  const next = assets.filter((asset) => asset.id !== resource.id).concat(resource)
  for (const code of references.variables) {
    if (!next.some((asset) => asset.kind === 'VARIABLE' && asset.code === code)) throw new Error(`变量不存在：${code}`)
  }
  for (const code of references.functions) {
    if (!next.some((asset) => asset.kind === 'FUNCTION' && asset.code === code)) throw new Error(`函数不存在：${code}`)
  }
  return true
}

/** 按运行时的语法和局部作用域读取已保存引用，不执行表达式、不维护第二份关系表。 */
export function analyzeAssetReferences(assets) {
  const variables = new Map(assets.filter((asset) => asset.kind === 'VARIABLE').map((asset) => [asset.code, asset.id]))
  const functions = new Map(assets.filter((asset) => asset.kind === 'FUNCTION').map((asset) => [asset.code, asset.id]))
  const scripts = new Map(assets.filter((asset) => asset.kind === 'SCRIPT').map((asset) => [asset.code, asset.id]))
  const screens = new Map(assets.filter((asset) => asset.kind === 'SCREEN').map((asset) => [asset.code, asset.id]))
  const symbols = new Map(assets.filter((asset) => asset.kind === 'SYMBOL').map((asset) => [asset.code, asset.id]))
  const apis = new Map(assets.filter((asset) => asset.kind === 'API').map((asset) => [asset.code, asset.id]))
  const variableIds = new Set(variables.values())
  const references = []
  const issues = []
  for (const asset of assets) {
    const targets = new Set()
    const missing = new Set()
    try {
      if (asset.kind === 'SCREEN') {
        for (const node of [...(asset.content.scadaDrawing?.nodes ?? []), ...(asset.content.scadaDrawing?.shapes ?? [])]) {
          if (node.symbol?.startsWith('custom_')) {
            if (symbols.has(node.symbol)) targets.add(symbols.get(node.symbol))
            else missing.add(`图库图元不存在：${node.symbol}`)
          }
          // 画面事件里的 HTTP 动作按接口代码引用接口资产，导入/引用分析与后端删除保护口径一致。
          for (const binding of node.eventBindings ?? []) {
            for (const action of binding?.actions ?? []) {
              if (action?.type !== 'HTTP_REQUEST' || !action.apiKey) continue
              if (apis.has(action.apiKey)) targets.add(apis.get(action.apiKey))
              else missing.add(`接口资产不存在：${action.apiKey}`)
            }
          }
          const id = node.binding?.variableId
          if (!id) {
            continue
          }
          if (variableIds.has(id)) {
            targets.add(id)
          } else {
            missing.add(`画面变量不存在：${id}`)
          }
        }
      } else if (asset.kind === 'DASHBOARD') {
        for (const id of dashboardVariableIds(asset.content)) {
          if (variableIds.has(id)) targets.add(id)
          else missing.add(`大屏变量不存在：${id}`)
        }
        for (const code of dashboardScreenIds(asset.content)) {
          if (screens.has(code)) targets.add(screens.get(code))
          else missing.add(`大屏画面不存在：${code}`)
        }
      } else if (asset.kind === 'FLOW') {
        for (const code of flowScriptCodes(asset)) {
          if (scripts.has(code)) {
            targets.add(scripts.get(code))
          } else {
            missing.add(`脚本不存在：${code}`)
          }
        }
      } else if (asset.kind === 'CONTROL_LOGIC') {
        validateControlDocument(asset.content)
        for (const id of controlVariableIds(asset.content)) {
          if (variableIds.has(id)) targets.add(id)
          else missing.add(`控制逻辑变量不存在：${id}`)
        }
      } else if (asset.kind === 'SCRIPT') {
        // 脚本按同一份语法与作用域规则取引用：局部变量、dim、for 变量与字符串都不算引用。
        const parsed = scriptReferences(asset)
        for (const code of parsed.variables) {
          if (variables.has(code)) {
            targets.add(variables.get(code))
          } else {
            missing.add(`变量不存在：${code}`)
          }
        }
        for (const code of parsed.functions) {
          if (functions.has(code)) {
            targets.add(functions.get(code))
          } else {
            missing.add(`函数不存在：${code}`)
          }
        }
      } else if (asset.kind === 'VARIABLE' && asset.content.source === 'API') {
        // 接口变量按接口代码引用接口资产：导入要带上它，删除前也要拦住。
        const code = asset.content.api
        if (typeof code === 'string' && apis.has(code)) targets.add(apis.get(code))
        else missing.add(`接口资产不存在：${code ?? ''}`)
      } else if (asset.kind === 'FUNCTION' || (asset.kind === 'VARIABLE' && asset.content.source === 'EXPRESSION')) {
        const parsed = inspect(asset)
        for (const code of parsed.variables) {
          if (variables.has(code)) {
            targets.add(variables.get(code))
          } else {
            missing.add(`变量不存在：${code}`)
          }
        }
        for (const code of parsed.functions) {
          if (functions.has(code)) {
            targets.add(functions.get(code))
          } else {
            missing.add(`函数不存在：${code}`)
          }
        }
      }
    } catch (cause) {
      missing.add(cause.message)
    }
    for (const targetId of targets) {
      references.push({ sourceId: asset.id, targetId })
    }
    for (const message of missing) {
      issues.push({ assetId: asset.id, message })
    }
  }
  return { references, issues }
}

/**
 * 组态资产的引用完整性：一次性给出**悬空引用**与**循环依赖**，供宿主在保存前整批拒绝。
 * 悬空引用指表达式/函数体引用了不存在的变量或函数；循环依赖指变量或函数互相引用成环，
 * 运行期只会得到 BAD，因此在保存阶段就拦住，避免把坏组态写进租户。
 * 画面引用变量身份，大屏还引用画面代码；缺失引用也会阻止保存。
 */
export function analyzeAssetGraph(assets) {
  const byId = new Map(assets.map((asset) => [asset.id, asset]))
  const variables = new Map(assets.filter((asset) => asset.kind === 'VARIABLE').map((asset) => [asset.code, asset]))
  const functions = new Map(assets.filter((asset) => asset.kind === 'FUNCTION').map((asset) => [asset.code, asset]))
  const scripts = new Map(assets.filter((asset) => asset.kind === 'SCRIPT').map((asset) => [asset.code, asset]))
  const screens = new Map(assets.filter((asset) => asset.kind === 'SCREEN').map((asset) => [asset.code, asset]))
  const symbols = new Map(assets.filter((asset) => asset.kind === 'SYMBOL').map((asset) => [asset.code, asset]))
  const apis = new Map(assets.filter((asset) => asset.kind === 'API').map((asset) => [asset.code, asset]))
  const edges = new Map()
  const missing = []
  for (const asset of assets) {
    const targets = new Set()
    if (asset.kind === 'FLOW') {
      for (const code of flowScriptCodes(asset)) {
        if (scripts.has(code)) {
          targets.add(scripts.get(code).id)
        } else {
          missing.push({ code: asset.code, name: asset.name, message: `脚本不存在：${code}` })
        }
      }
      edges.set(asset.id, [...targets])
      continue
    }
    if (asset.kind === 'SCRIPT') {
      let references
      try {
        references = scriptReferences(asset)
      } catch (cause) {
        // 脚本语法错误必须在保存前拒绝：直接报出来，而不是静默跳过。
        // （表达式/函数体的语法错误由 validateResource 负责，脚本这里由本分析负责，避免两处重复。）
        throw new Error(`${asset.name}（${asset.code}）${cause.message}`)
      }
      for (const code of references.variables) {
        if (variables.has(code)) {
          targets.add(variables.get(code).id)
        } else {
          missing.push({ code: asset.code, name: asset.name, message: `变量不存在：${code}` })
        }
      }
      for (const code of references.functions) {
        if (functions.has(code)) {
          targets.add(functions.get(code).id)
        } else {
          missing.push({ code: asset.code, name: asset.name, message: `函数不存在：${code}` })
        }
      }
      edges.set(asset.id, [...targets])
      continue
    }
    if (asset.kind === 'VARIABLE' && asset.content.source === 'API') {
      const target = apis.get(asset.content.api)
      if (target) {
        targets.add(target.id)
      } else {
        missing.push({ code: asset.code, name: asset.name, message: `接口资产不存在：${asset.content.api ?? ''}` })
      }
      edges.set(asset.id, [...targets])
      continue
    }
    if (asset.kind === 'FUNCTION' || (asset.kind === 'VARIABLE' && asset.content.source === 'EXPRESSION')) {
      let parsed
      try {
        parsed = inspect(asset)
      } catch (cause) {
        // 语法错误由保存时的定义校验负责报错，这里不重复报同一件事。
        continue
      }
      for (const code of parsed.variables) {
        if (variables.has(code)) {
          targets.add(variables.get(code).id)
        } else {
          missing.push({ code: asset.code, name: asset.name, message: `变量不存在：${code}` })
        }
      }
      for (const code of parsed.functions) {
        if (functions.has(code)) {
          targets.add(functions.get(code).id)
        } else {
          missing.push({ code: asset.code, name: asset.name, message: `函数不存在：${code}` })
        }
      }
    } else if (asset.kind === 'CONTROL_LOGIC') {
      try {
        validateControlDocument(asset.content)
        for (const id of controlVariableIds(asset.content)) {
          if (byId.get(id)?.kind === 'VARIABLE') targets.add(id)
          else missing.push({ code: asset.code, name: asset.name, message: `控制逻辑变量不存在：${id}` })
        }
      }
      catch (cause) { missing.push({ code: asset.code, name: asset.name, message: cause.message }) }
    } else if (asset.kind === 'SCREEN' || asset.kind === 'DASHBOARD') {
      // 画面节点直接存变量身份；大屏按同一协议取引用的变量身份。
      const declared = asset.kind === 'SCREEN'
        ? [...(asset.content.scadaDrawing?.nodes ?? []), ...(asset.content.scadaDrawing?.shapes ?? [])].map((node) => node.binding?.variableId).filter(Boolean)
        : dashboardVariableIds(asset.content)
      for (const id of declared) {
        if (!byId.has(id)) {
          missing.push({ code: asset.code, name: asset.name, message: `变量不存在：${id}` })
        }
      }
      if (asset.kind === 'SCREEN') {
        for (const node of [...(asset.content.scadaDrawing?.nodes ?? []), ...(asset.content.scadaDrawing?.shapes ?? [])]) {
          if (!node.symbol?.startsWith('custom_')) continue
          if (symbols.has(node.symbol)) targets.add(symbols.get(node.symbol).id)
          else missing.push({ code: asset.code, name: asset.name, message: `图库图元不存在：${node.symbol}` })
        }
      }
      if (asset.kind === 'DASHBOARD') {
        for (const code of dashboardScreenIds(asset.content)) {
          if (screens.has(code)) targets.add(screens.get(code).id)
          else missing.push({ code: asset.code, name: asset.name, message: `画面不存在：${code}` })
        }
      }
    }
    edges.set(asset.id, [...targets])
  }
  // 深度优先找出所有环，按标识排序后输出，便于界面稳定展示。
  const cycles = []
  const seen = new Set()
  const state = new Map()
  const stack = []
  const walk = (id) => {
    state.set(id, 'visiting')
    stack.push(id)
    for (const next of edges.get(id) ?? []) {
      if (state.get(next) === 'visiting') {
        const start = stack.indexOf(next)
        const ring = stack.slice(start).map((item) => byId.get(item)).filter(Boolean).map((item) => item.code)
        const key = [...ring].sort().join('|')
        if (ring.length && !seen.has(key)) {
          seen.add(key)
          cycles.push(ring)
        }
      } else if (!state.has(next)) {
        walk(next)
      }
    }
    stack.pop()
    state.set(id, 'done')
  }
  for (const id of edges.keys()) {
    if (!state.has(id)) walk(id)
  }
  return { cycles, missing }
}

/** 反向遍历依赖链，分开直接引用与间接影响；循环和重复路径只访问一次。 */
export function traceAssetReferences(analysis, assetId) {
  const dependencies = new Set()
  const reverse = new Map()
  for (const { sourceId, targetId } of analysis.references) {
    if (sourceId === assetId) {
      dependencies.add(targetId)
    }
    if (!reverse.has(targetId)) {
      reverse.set(targetId, new Set())
    }
    reverse.get(targetId).add(sourceId)
  }
  const direct = new Set(reverse.get(assetId) ?? [])
  direct.delete(assetId)
  const visited = new Set([assetId])
  const pending = [assetId]
  for (let index = 0; index < pending.length; index++) {
    for (const id of reverse.get(pending[index]) ?? []) {
      if (!visited.has(id)) {
        visited.add(id)
        pending.push(id)
      }
    }
  }
  return {
    dependencies: [...dependencies],
    dependents: [...direct],
    indirectDependents: pending.slice(1).filter((id) => !direct.has(id))
  }
}

/** 位号换算只对数值型设备变量生效：工程量 = 系数 × 原始值 + 偏移。 */
const SCALING_LIMIT = 1e12

/**
 * 读取生效的换算参数；未配置时等价于 1/0，与省略写法完全一致。
 * 换算在采集侧做一次，画面、趋势、归档与告警消费的都是换算后的工程量。
 */
function variableScaling(content) {
  const block = content.engineering
  if (block == null) return { scale: 1, offset: 0 }
  if (typeof block !== 'object' || Array.isArray(block)) throw new Error('位号工程属性应为对象')
  const scale = block.scale ?? 1
  const offset = block.offset ?? 0
  if (typeof scale !== 'number' || !Number.isFinite(scale) || Math.abs(scale) > SCALING_LIMIT) {
    throw new Error('位号换算系数应为有限数值')
  }
  if (typeof offset !== 'number' || !Number.isFinite(offset) || Math.abs(offset) > SCALING_LIMIT) {
    throw new Error('位号换算偏移应为有限数值')
  }
  return { scale, offset }
}

/** 只有数值型设备变量可以配置换算；系数为 0 会把量程压成一个点，直接拒绝。 */
/** 函数参数类型契约：只允许 number/string/boolean，键必须出现在同名参数上。 */
const PARAM_TYPES = new Set(['number', 'string', 'boolean'])

function paramTypes(content) {
  const declared = content.paramTypes
  if (declared == null) return {}
  if (typeof declared !== 'object' || Array.isArray(declared)) throw new Error('函数参数类型应为对象')
  const names = new Set(content.params ?? [])
  const result = {}
  for (const [name, type] of Object.entries(declared)) {
    if (!names.has(name)) throw new Error(`参数类型 ${name} 没有同名参数`)
    if (typeof type !== 'string' || !PARAM_TYPES.has(type)) throw new Error('函数参数类型只支持 number、string 或 boolean')
    result[name] = type
  }
  return result
}

function validateParamTypes(content) {
  paramTypes(content)
}

function validateVariableScaling(content) {
  const block = content.engineering
  const configured = block != null && typeof block === 'object' && !Array.isArray(block) &&
    (block.scale !== undefined || block.offset !== undefined)
  if (!configured) return
  // 设备点位与接口取值都是「原始量」；计算变量已经在表达式里换算，不再叠加。
  if (!['DEVICE', 'API'].includes(content.source) || content.type !== 'number') throw new Error('只有数值型设备点位或接口变量可以配置换算系数与偏移')
  if (variableScaling(content).scale === 0) throw new Error('位号换算系数不能为 0')
}

/**
 * 接口变量的形状：一个接口标识 + 一条取值路径 + 有效期；取值路径与画面绑定同一套语法。
 *
 * 首段允许 `[n]`：响应根是数组时（`/users` 这类列表接口）字段路径天然从下标开始，
 * 与 `api-value.mjs#parseValuePath`、`scada-kernel/graphics/scene-core.mjs#API_VALUE_PATH`、
 * Kotlin 侧 `drawingApiPathPattern` 同一套，改这里必须四处一起改。
 */
export const VARIABLE_API_PATH = /^(?:\[[0-9]{1,4}\]|[A-Za-z_$][A-Za-z0-9_$]*)(?:\.[A-Za-z_$][A-Za-z0-9_$]*|\[[0-9]{1,4}\])*$/

function validateVariableApi(resource, assets) {
  const content = resource.content
  const api = content.api
  if (typeof api !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(api)) {
    throw new Error('接口变量需要选择接口资产')
  }
  const path = typeof content.path === 'string' ? content.path.trim() : ''
  if (!path || path.length > 200 || !VARIABLE_API_PATH.test(path)) {
    throw new Error('接口变量的取值路径只支持 a.b 与 [0] 下标（可以下标开头，如 [0].name）')
  }
  const maxAge = content.maxAgeMillis ?? 30000
  if (typeof maxAge !== 'number' || !Number.isFinite(maxAge) || maxAge < 1000 || maxAge > 3600000) {
    throw new Error('接口变量的有效期应为 1 秒至 1 小时')
  }
  if (assets.length && !assets.some((asset) => asset.kind === 'API' && asset.code === api)) {
    throw new Error(`接口资产不存在：${api}`)
  }
}

function typed(value, type) {
  if (typeof value !== type || (type === 'number' && !Number.isFinite(value))) throw new Error(`运行结果与 ${type} 类型不一致`)
  if (type === 'string' && value.length > 16384) throw new Error('变量字符串过长')
  return value
}

/**
 * 租户变量从持久化定义与真实采样计算；坏质量和循环依赖显式保留，绝不补零。
 *
 * `observations` 是设备采样快照，`apiValues` 是宿主预取的接口读数（键是变量代码）。
 * 两者都只是「已经拿到的值」，求值本身不发请求，因此同一份函数在浏览器、JVM 与测试里语义一致。
 */
export function evaluateAssets(assets, observations = {}, now = Date.now(), targets, apiValues = {}) {
  const variables = new Map(assets.filter((asset) => asset.kind === 'VARIABLE').map((asset) => [asset.code, asset]))
  const functions = new Map(assets.filter((asset) => asset.kind === 'FUNCTION').map((asset) => [asset.code, asset]))
  const results = new Map()
  const active = new Set()
  const parsed = new Map()
  const analysis = (asset) => {
    if (!parsed.has(asset.code)) parsed.set(asset.code, inspect(asset))
    return parsed.get(asset.code)
  }
  const definitions = functionDefinitions([...functions.values()])

  function resolve(code) {
    if (results.has(code)) return results.get(code)
    const asset = variables.get(code)
    if (!asset) throw new Error(`变量不存在：${code}`)
    if (active.has(code)) throw new Error(`变量存在循环依赖：${[...active, code].join(' → ')}`)
    active.add(code)
    let result
    try {
      result = sample(asset)
      result.value = typed(result.value, asset.content.type)
    } catch (cause) {
      result = { value: null, quality: cause.quality || 'BAD', message: cause.message, sampledAt: cause.sampledAt ?? now }
    } finally {
      active.delete(code)
    }
    result = { id: asset.id, code, name: asset.name, ...result }
    results.set(code, result)
    return result
  }

  function sample(asset) {
    const config = asset.content
    if (config.source === 'INTERNAL') return { value: config.value, quality: 'GOOD', sampledAt: now }
    if (config.source === 'DEVICE') {
      const row = observations[config.deviceId]?.find((item) => item.sample.key === config.key)
      if (!row) throw Object.assign(new Error('设备暂无有效采样'), { quality: 'MISSING' })
      const quality = String(row.sample.quality).toUpperCase()
      const sampledAt = row.sample.sourceTimeMillis ?? Date.parse(row.sampledAt)
      if (!['GOOD', 'OK', 'NORMAL'].includes(quality)) throw Object.assign(new Error(`设备采样质量：${quality}`), { quality, sampledAt: Number.isFinite(sampledAt) ? sampledAt : now })
      if (row.sample.value == null) throw Object.assign(new Error('设备暂无有效采样'), { quality: 'MISSING' })
      if (!Number.isFinite(sampledAt) || sampledAt > now + 1000 || now - sampledAt > (config.maxAgeMillis ?? 30000)) {
        throw Object.assign(new Error('设备采样已过期'), { quality: 'STALE', sampledAt })
      }
      const { scale, offset } = variableScaling(config)
      return { value: scale === 1 && offset === 0 ? row.sample.value : row.sample.value * scale + offset, quality: 'GOOD', sampledAt }
    }
    // 接口变量：值由宿主按 `content.api` + `content.path` 预取，这里只判质量与新鲜度。
    // 「谁去发请求」留给宿主（浏览器轮询 / JVM 调度），求值器仍然只消费快照。
    if (config.source === 'API') {
      const entry = apiValues[asset.code]
      if (!entry) throw Object.assign(new Error('接口暂无有效取值'), { quality: 'MISSING' })
      if (entry.error) throw Object.assign(new Error(`接口调用失败：${entry.error}`), { quality: 'BAD' })
      const sampledAt = Number(entry.sampledAt)
      if (!Number.isFinite(sampledAt) || sampledAt > now + 1000 || now - sampledAt > (config.maxAgeMillis ?? 30000)) {
        throw Object.assign(new Error('接口取值已过期'), { quality: 'STALE', sampledAt: Number.isFinite(sampledAt) ? sampledAt : now })
      }
      if (entry.value == null) throw Object.assign(new Error('接口暂无有效取值'), { quality: 'MISSING', sampledAt })
      const { scale, offset } = variableScaling(config)
      const value = typeof entry.value === 'number' && (scale !== 1 || offset !== 0)
        ? entry.value * scale + offset
        : entry.value
      return { value, quality: 'GOOD', sampledAt }
    }
    if (config.source !== 'EXPRESSION') throw new Error('未知变量来源')
    const context = Object.create(null)
    let sampledAt = now
    const visited = new Set()
    const include = (entry) => {
      if (visited.has(entry.code)) return
      visited.add(entry.code)
      const references = analysis(entry)
      for (const dependency of references.variables) {
        const reading = resolve(dependency)
        if (reading.quality !== 'GOOD') throw Object.assign(new Error(`${dependency}: ${reading.message}`), { quality: reading.quality, sampledAt: reading.sampledAt })
        context[dependency] = reading.value
        sampledAt = Math.min(sampledAt, reading.sampledAt)
      }
      for (const dependency of references.functions) {
        const fn = functions.get(dependency)
        if (!fn) throw new Error(`函数不存在：${dependency}`)
        include(fn)
      }
    }
    include(asset)
    const output = run(analysis(asset).ast, { variables: context, functions: definitions, context: { now } }, { maxSteps: 10000 })
    return { value: output.variables.__result, quality: 'GOOD', sampledAt }
  }

  return (targets ?? [...variables.keys()]).map(resolve)
}

export function functionDefinitions(assets) {
  return Object.fromEntries(assets.filter((asset) => asset.kind === 'FUNCTION').map((asset) => [asset.code, {
    params: asset.content.params.map((name) => ({ name, type: paramTypes(asset.content)[name] ?? 'any' })),
    body: asset.content.body,
    returns: asset.content.returns
  }]))
}

/** 草稿试算只计算目标及其依赖，不保存定义，也不让无关变量的错误阻断调试。 */
export function previewResource(resource, args, assets, observations = {}, now = Date.now(), apiValues = {}) {
  try {
    validateResource(resource, assets)
    if (!Array.isArray(args) || args.length > 16) {
      throw new Error('试算参数最多支持 16 项')
    }
    if (resource.kind === 'FUNCTION' && args.length !== resource.content.params.length) {
      throw new Error('试算参数数量与函数定义不一致')
    }
    if (resource.kind === 'VARIABLE' && args.length) {
      throw new Error('变量试算不接受函数参数')
    }
    const next = assets.filter((asset) => asset.id !== resource.id).concat(resource)
    const analysis = analyzeAssetReferences(next)
    const forward = new Map()
    for (const { sourceId, targetId } of analysis.references) {
      if (!forward.has(sourceId)) {
        forward.set(sourceId, [])
      }
      forward.get(sourceId).push(targetId)
    }
    const needed = new Set([resource.id])
    const pending = [resource.id]
    for (let index = 0; index < pending.length; index++) {
      for (const id of forward.get(pending[index]) ?? []) {
        if (!needed.has(id)) {
          needed.add(id)
          pending.push(id)
        }
      }
    }
    const inputs = next.filter((asset) => asset.kind === 'VARIABLE' && asset.id !== resource.id && needed.has(asset.id))
    let target = resource
    if (resource.kind === 'FUNCTION') {
      const codes = new Set(next.map((asset) => asset.code))
      const temporary = (content) => {
        let code = '__preview_' + next.length
        while (codes.has(code)) {
          code += '_'
        }
        codes.add(code)
        const asset = { id: code, code, name: code, kind: 'VARIABLE', content }
        next.push(asset)
        return asset
      }
      // 参数以值放入临时变量，不把用户输入拼成脚本源码。
      const parameters = args.map((value) => {
        if (!['number', 'string', 'boolean'].includes(typeof value)) {
          throw new Error('函数试算参数只能使用数值、文本或布尔值')
        }
        typed(value, typeof value)
        return temporary({ type: typeof value, source: 'INTERNAL', value }).code
      })
      target = temporary({ type: resource.content.returns, source: 'EXPRESSION', expression: resource.code + '(' + parameters.join(',') + ')' })
    }
    const values = evaluateAssets(next, observations, now, [target.code, ...inputs.map((asset) => asset.code)], apiValues)
    const { value, quality, sampledAt, message } = values[0]
    return { value, quality, sampledAt, message, inputs: values.slice(1) }
  } catch (cause) {
    return { value: null, quality: 'BAD', sampledAt: now, message: cause.message, inputs: [] }
  }
}

/** 租户点值试算按当前图的绑定沿共享引用图取依赖，不扫描无关设备。 */
export function controlInputs(resource, assets, mode) {
  if (resource.kind !== 'CONTROL_LOGIC' || !['fbd', 'sfc'].includes(mode)) throw new Error('请选择控制逻辑及图类型')
  validateControlDocument(resource.content)
  const needed = new Set(controlVariableIds(resource.content, mode))
  const byId = new Map(assets.map((asset) => [asset.id, asset]))
  for (const id of needed) {
    if (!byId.has(id)) throw new Error(`控制逻辑变量不存在：${id}`)
    if (byId.get(id).kind !== 'VARIABLE') throw new Error('控制逻辑只能绑定租户变量')
  }
  const analysis = analyzeAssetReferences(assets.filter((asset) => asset.kind !== 'CONTROL_LOGIC'))
  const pending = [...needed]
  for (let index = 0; index < pending.length; index++) {
    const id = pending[index]
    if (!byId.has(id)) throw new Error(`控制逻辑变量不存在：${id}`)
    const issue = analysis.issues.find((item) => item.assetId === id)
    if (issue) throw new Error(issue.message)
    for (const edge of analysis.references.filter((item) => item.sourceId === id)) {
      if (!needed.has(edge.targetId)) {
        needed.add(edge.targetId)
        pending.push(edge.targetId)
      }
    }
  }
  const inputs = assets.filter((asset) => needed.has(asset.id) && asset.kind === 'VARIABLE')
  return inputs
}

/** 状态是本次试算的临时输入，只接受当前图中有效的步与有限时间。 */
function controlTrialState(state, chart, now) {
  if (state == null) return undefined
  const ids = new Set(chart.steps.map((step) => step.id))
  if (!state || typeof state !== 'object' || !Array.isArray(state.active) || state.active.length > ids.size || new Set(state.active).size !== state.active.length || state.active.some((id) => !ids.has(id))) throw new Error('顺序图试算状态不合法')
  const since = state.since ?? {}
  const alarms = state.alarms ?? {}
  if (!since || !alarms || typeof since !== 'object' || typeof alarms !== 'object' || Array.isArray(since) || Array.isArray(alarms) || Object.entries(since).some(([id, value]) => !ids.has(id) || !Number.isFinite(value) || value < 0 || value > now) || Object.entries(alarms).some(([id, value]) => !ids.has(id) || typeof value !== 'boolean')) throw new Error('顺序图计时状态不合法')
  return { active: state.active, since, alarms }
}

export function previewControl(resource, assets, observations, now, mode, state, singleStep = false, apiValues = {}) {
  const inputs = evaluateAssets(assets, observations, now, controlInputs(resource, assets, mode).map((asset) => asset.code), apiValues)
  const failed = inputs.find((input) => input.quality !== 'GOOD')
  if (failed) return { value: null, quality: failed.quality, sampledAt: failed.sampledAt, message: `变量 ${failed.code} 不可用：${failed.message ?? failed.quality}`, inputs }
  const values = new Map(inputs.map((input) => [input.id, input.value]))
  const tags = Object.fromEntries(resource.content[mode].tags.map((tag) => {
    const raw = tag.value.trim()
    const number = Number(raw)
    const constant = raw === 'true' || raw === 'false' ? raw === 'true' : raw !== '' && Number.isFinite(number) ? number : raw
    return [tag.key, tag.variableId ? values.get(tag.variableId) : constant]
  }))
  const value = mode === 'fbd'
    ? evaluateFbd(resource.content.fbd, tags, { now, registry: controlBlockRegistry(resource.content.customBlocks) })
    : advanceSfc(resource.content.sfc, { tags, now, state: controlTrialState(state, resource.content.sfc, now), singleStep })
  const sampled = inputs.map((input) => input.sampledAt).filter(Number.isFinite)
  return { value, quality: 'GOOD', sampledAt: sampled.length ? Math.min(...sampled) : now, inputs }
}
