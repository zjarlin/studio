/**
 * 通用的工具、资源与 MCP 注册层。
 *
 * 领域服务用 `@Tool` / `@Resource` 声明能力；本模块只负责收集元数据、形成稳定
 * 描述符并投影到调用方。它不读取业务数据库，也不绑定某个插件、页面或模型框架。
 */

var toolMethods = new WeakMap()
var resourceMethods = new WeakMap()
var toolFunctions = new WeakMap()
var resourceFunctions = new WeakMap()
function addMetadata(store, target, key, value) {
  let methods = store.get(target)
  if (!methods) {
    methods = new Map()
    store.set(target, methods)
  }
  if (methods.has(key)) throw new Error(`装饰的方法已经声明：${String(key)}`)
  methods.set(key, value)
}
function Tool(metadata) {
  validateToolMetadata(metadata)
  const normalized = {
    ...metadata,
    tags: [...(metadata.tags ?? [])],
    resources: [...(metadata.resources ?? [])],
  }
  return (target, propertyKey, descriptor) => {
    if (propertyKey && typeof propertyKey === 'object') {
      if (
        propertyKey.kind !== 'method' ||
        propertyKey.static ||
        propertyKey.private ||
        typeof target !== 'function'
      )
        throw new Error('@Tool 只能用于实例方法')
      toolFunctions.set(target, normalized)
      return target
    }
    if (typeof descriptor?.value !== 'function')
      throw new Error('@Tool 只能用于方法')
    addMetadata(toolMethods, target, propertyKey, normalized)
    return descriptor
  }
}
function Resource(metadata) {
  if (
    !metadata.id.trim() ||
    !metadata.uriTemplate.trim() ||
    !metadata.title.trim()
  ) {
    throw new Error('@Resource 需要 id、uriTemplate 与 title')
  }
  const normalized = { ...metadata, tags: [...(metadata.tags ?? [])] }
  return (target, propertyKey, descriptor) => {
    if (propertyKey && typeof propertyKey === 'object') {
      if (
        propertyKey.kind !== 'method' ||
        propertyKey.static ||
        propertyKey.private ||
        typeof target !== 'function'
      )
        throw new Error('@Resource 只能用于实例方法')
      resourceFunctions.set(target, normalized)
      return target
    }
    if (typeof descriptor?.value !== 'function')
      throw new Error('@Resource 只能用于方法')
    addMetadata(resourceMethods, target, propertyKey, normalized)
    return descriptor
  }
}
function validateToolMetadata(metadata) {
  if (!/^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)+$/.test(metadata.id)) {
    throw new Error('能力 id 必须使用小写点分标识')
  }
  if (
    !metadata.title.trim() ||
    !metadata.description.trim() ||
    !metadata.group.trim()
  ) {
    throw new Error('能力需要 title、description 与 group')
  }
  if (!metadata.inputSchema || metadata.inputSchema.type !== 'object') {
    throw new Error('能力 inputSchema 必须是 JSON Schema object')
  }
}
function toolNameOf(metadata) {
  if (metadata.name?.trim()) return metadata.name.trim()
  return metadata.id.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 64)
}
function metadataForPrototype(store, functions, prototype) {
  const result = []
  const seen = new Set()
  let current = prototype
  while (current && current !== Object.prototype) {
    const methods = store.get(current)
    for (const [key, metadata] of methods?.entries() ?? []) {
      if (seen.has(key)) continue
      seen.add(key)
      result.push([key, metadata])
    }
    for (const key of Reflect.ownKeys(current)) {
      if (seen.has(key)) continue
      const value = Object.getOwnPropertyDescriptor(current, key)?.value
      if (typeof value === 'function' && functions.has(value)) {
        seen.add(key)
        result.push([key, functions.get(value)])
      }
    }
    current = Object.getPrototypeOf(current)
  }
  return result
}
function templatePattern(template) {
  const escaped = template
    .split(/(\{[A-Za-z][A-Za-z0-9_]*\})/)
    .map((part) =>
      /^\{[A-Za-z][A-Za-z0-9_]*\}$/.test(part)
        ? `(?<${part.slice(1, -1)}>[^/]+)`
        : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    )
    .join('')
  return new RegExp(`^${escaped}$`)
}
function matchTemplate(template, uri) {
  const match = templatePattern(template).exec(uri)
  if (!match?.groups) return
  return Object.fromEntries(
    Object.entries(match.groups).map(([key, value]) => [
      key,
      decodeURIComponent(value),
    ]),
  )
}

class ToolRegistry {
  capabilities = new Map()
  toolNames = new Map()
  resources = new Map()
  register(instance) {
    const prototype = Object.getPrototypeOf(instance)
    if (!prototype || prototype === Object.prototype)
      throw new Error('能力实例缺少类原型')
    const capabilityEntries = []
    const resourceEntries = []
    try {
      const pendingNames = new Set()
      for (const [method, metadata] of metadataForPrototype(
        toolMethods,
        toolFunctions,
        prototype,
      )) {
        const toolName = toolNameOf(metadata)
        if (this.capabilities.has(metadata.id))
          throw new Error(`能力 id 重复：${metadata.id}`)
        if (this.toolNames.has(toolName) || pendingNames.has(toolName))
          throw new Error(`工具名重复：${toolName}`)
        pendingNames.add(toolName)
        capabilityEntries.push([metadata.id, { instance, metadata, method }])
      }
      for (const [method, metadata] of metadataForPrototype(
        resourceMethods,
        resourceFunctions,
        prototype,
      )) {
        if (this.resources.has(metadata.id))
          throw new Error(`资源 id 重复：${metadata.id}`)
        resourceEntries.push([metadata.id, { instance, metadata, method }])
      }
      for (const [id, entry] of capabilityEntries) {
        this.capabilities.set(id, entry)
        this.toolNames.set(toolNameOf(entry.metadata), id)
      }
      for (const [id, entry] of resourceEntries) this.resources.set(id, entry)
    } catch (error) {
      for (const [id] of capabilityEntries) this.capabilities.delete(id)
      for (const [id, entry] of resourceEntries) this.resources.delete(id)
      throw error
    }
    return () => {
      for (const [id, entry] of capabilityEntries) {
        if (this.capabilities.get(id) === entry) this.capabilities.delete(id)
      }
      for (const name of this.toolNames.keys()) {
        const id = this.toolNames.get(name)
        if (id && !this.capabilities.has(id)) this.toolNames.delete(name)
      }
      for (const [id, entry] of resourceEntries) {
        if (this.resources.get(id) === entry) this.resources.delete(id)
      }
    }
  }
  list(filter = {}) {
    const requiredTags = filter.tags ?? []
    return [...this.capabilities.values()]
      .filter(
        ({ metadata }) => !filter.group || metadata.group === filter.group,
      )
      .filter(
        ({ metadata }) =>
          requiredTags.length === 0 ||
          (filter.anyTag
            ? requiredTags.some((tag) => metadata.tags?.includes(tag))
            : requiredTags.every((tag) => metadata.tags?.includes(tag))),
      )
      .map(({ metadata }) => ({
        id: metadata.id,
        name: toolNameOf(metadata),
        title: metadata.title,
        description: metadata.description,
        parameters: metadata.inputSchema,
        ...(metadata.outputSchema
          ? { outputSchema: metadata.outputSchema }
          : {}),
        group: metadata.group,
        tags: [...(metadata.tags ?? [])],
        effect: metadata.effect ?? 'read',
        confirmation:
          metadata.confirmation ??
          (metadata.effect === 'write' || metadata.effect === 'admin'
            ? 'explicit'
            : 'none'),
        destructive: metadata.destructive ?? false,
        idempotent: metadata.idempotent ?? metadata.effect === 'read',
        openWorld: metadata.openWorld ?? false,
        resources: [...(metadata.resources ?? [])],
      }))
  }
  async call(id, input, context) {
    const entry = this.capabilities.get(id)
    if (!entry) throw new Error(`未知能力：${id}`)
    context.signal?.throwIfAborted()
    const method = entry.instance[entry.method]
    const result = await method.call(entry.instance, input, context)
    context.signal?.throwIfAborted()
    return result
  }
  toAgentTools(filter = {}) {
    return this.list(filter).map((descriptor) => ({
      name: descriptor.name,
      description: `${descriptor.title}
${descriptor.description}`,
      parameters: descriptor.parameters,
      execute: (args, context) => this.call(descriptor.id, args, context),
    }))
  }
  listResources(filter = {}) {
    return [...this.resources.values()]
      .filter(
        ({ metadata }) => !filter.group || metadata.group === filter.group,
      )
      .filter(
        ({ metadata }) =>
          !filter.tags?.length ||
          filter.tags.every((tag) => metadata.tags?.includes(tag)),
      )
      .map(({ metadata }) => ({
        ...metadata,
        tags: [...(metadata.tags ?? [])],
      }))
  }
  async readResource(uri, context) {
    for (const entry of this.resources.values()) {
      const params = matchTemplate(entry.metadata.uriTemplate, uri)
      if (!params) continue
      context.signal?.throwIfAborted()
      const method = entry.instance[entry.method]
      const result = await method.call(entry.instance, params, context)
      context.signal?.throwIfAborted()
      return result
    }
    throw new Error(`未知资源：${uri}`)
  }
}

var PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
var MAX_REQUEST_BYTES = 4 * 1024 * 1024
function jsonResponse(body, status = 200) {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  })
}
function rpcError(id, code, message, data) {
  return {
    jsonrpc: '2.0',
    id,
    error: { code, message, ...(data === undefined ? {} : { data }) },
  }
}
function isRequest(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const item = value
  return (
    item.jsonrpc === '2.0' &&
    typeof item.method === 'string' &&
    (item.id === undefined ||
      item.id === null ||
      typeof item.id === 'string' ||
      typeof item.id === 'number')
  )
}
function mcpTool(descriptor) {
  return {
    name: descriptor.name,
    title: descriptor.title,
    description: descriptor.description,
    inputSchema: descriptor.parameters,
    ...(descriptor.outputSchema
      ? { outputSchema: descriptor.outputSchema }
      : {}),
    annotations: {
      readOnlyHint: descriptor.effect === 'read',
      destructiveHint: descriptor.destructive,
      idempotentHint: descriptor.idempotent,
      openWorldHint: descriptor.openWorld,
    },
  }
}
function toolErrorPayload(error) {
  const value = error && typeof error === 'object' ? error : {}
  const status = typeof value.status === 'number' ? value.status : undefined
  const defaultCode =
    status === 403
      ? 'PERMISSION_DENIED'
      : status === 404
        ? 'NOT_FOUND'
        : status === 409
          ? 'CONFLICT'
          : status === 400 || status === 422
            ? 'INVALID_ARGUMENT'
            : 'TOOL_EXECUTION_FAILED'
  return {
    error: {
      code: typeof value.code === 'string' ? value.code : defaultCode,
      message: error instanceof Error ? error.message : String(error),
      ...(value.details && typeof value.details === 'object'
        ? { details: value.details }
        : {}),
      ...(typeof value.retryable === 'boolean'
        ? { retryable: value.retryable }
        : {}),
    },
  }
}

function textResult(value, isError = false) {
  let text
  try {
    text = JSON.stringify(value ?? null)
  } catch (error) {
    text = JSON.stringify({
      error: error instanceof Error ? error.message : String(error),
    })
    isError = true
  }
  return {
    content: [{ type: 'text', text }],
    ...(value && typeof value === 'object' && !Array.isArray(value)
      ? { structuredContent: value }
      : {}),
    ...(isError ? { isError: true } : {}),
  }
}
async function dispatch(request, options, incoming) {
  const id = request.id
  const notification = id === undefined
  const params =
    request.params &&
    typeof request.params === 'object' &&
    !Array.isArray(request.params)
      ? request.params
      : {}
  if (request.method === 'notifications/initialized') return
  if (notification) return
  if (id === undefined) return rpcError(null, -32600, '缺少 JSON-RPC id')
  if (request.method === 'initialize') {
    const requested =
      typeof params.protocolVersion === 'string' ? params.protocolVersion : ''
    const protocolVersion = PROTOCOL_VERSIONS.includes(requested)
      ? requested
      : PROTOCOL_VERSIONS[0]
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion,
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
        },
        serverInfo: { name: options.name, version: options.version },
        ...(options.instructions ? { instructions: options.instructions } : {}),
      },
    }
  }
  if (request.method === 'ping') return { jsonrpc: '2.0', id, result: {} }
  if (request.method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: { tools: options.registry.list(options.filter).map(mcpTool) },
    }
  }
  if (request.method === 'resources/list') {
    return { jsonrpc: '2.0', id, result: { resources: [] } }
  }
  if (request.method === 'resources/templates/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        resourceTemplates: options.registry
          .listResources(options.filter ?? {})
          .map((resource) => ({
            uriTemplate: resource.uriTemplate,
            name: resource.title,
            description: resource.description,
            ...(resource.mimeType ? { mimeType: resource.mimeType } : {}),
          })),
      },
    }
  }
  let context
  const contextOf = async () => {
    if (context) return context
    try {
      context = await options.context(incoming)
      return context
    } catch (error) {
      throw Object.assign(
        new Error(error instanceof Error ? error.message : String(error)),
        { rpcCode: -32001 },
      )
    }
  }
  if (request.method === 'tools/call') {
    const name = typeof params.name === 'string' ? params.name : ''
    const descriptor = options.registry
      .list(options.filter)
      .find((tool) => tool.name === name)
    if (!descriptor) return rpcError(id, -32602, `未知工具：${name}`)
    try {
      const result = await options.registry.call(
        descriptor.id,
        params.arguments ?? {},
        await contextOf(),
      )
      return { jsonrpc: '2.0', id, result: textResult(result) }
    } catch (error) {
      if (error && typeof error === 'object' && 'rpcCode' in error) {
        return rpcError(
          id,
          Number(error.rpcCode),
          error instanceof Error ? error.message : String(error),
        )
      }
      return {
        jsonrpc: '2.0',
        id,
        result: textResult(toolErrorPayload(error), true),
      }
    }
  }
  if (request.method === 'resources/read') {
    const uri = typeof params.uri === 'string' ? params.uri : ''
    if (!uri) return rpcError(id, -32602, 'resources/read 缺少 uri')
    try {
      const result = await options.registry.readResource(uri, await contextOf())
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(result ?? null),
            },
          ],
        },
      }
    } catch (error) {
      const code =
        error && typeof error === 'object' && 'rpcCode' in error
          ? Number(error.rpcCode)
          : -32002
      return rpcError(
        id,
        code,
        error instanceof Error ? error.message : String(error),
      )
    }
  }
  return rpcError(id, -32601, `不支持的方法：${request.method}`)
}
function createMcpHandler(options) {
  return async (request, requestContext) => {
    if (request.method === 'GET') {
      return new Response('Method Not Allowed', {
        status: 405,
        headers: { Allow: 'POST, DELETE' },
      })
    }
    if (request.method === 'DELETE') return new Response(null, { status: 204 })
    if (request.method !== 'POST') {
      return new Response('Method Not Allowed', {
        status: 405,
        headers: { Allow: 'POST, DELETE' },
      })
    }
    const declared = Number(request.headers.get('content-length') ?? 0)
    if (declared > MAX_REQUEST_BYTES)
      return jsonResponse(rpcError(null, -32600, '请求过大'), 413)
    let payload
    try {
      const text = await request.text()
      if (new TextEncoder().encode(text).byteLength > MAX_REQUEST_BYTES) {
        return jsonResponse(rpcError(null, -32600, '请求过大'), 413)
      }
      payload = JSON.parse(text)
    } catch {
      return jsonResponse(rpcError(null, -32700, 'JSON 解析失败'))
    }
    const requests = Array.isArray(payload) ? payload : [payload]
    const dispatchOptions = requestContext
      ? { ...options, context: async () => requestContext }
      : options
    const responses = []
    for (const candidate of requests) {
      if (!isRequest(candidate)) {
        responses.push(rpcError(null, -32600, '无效的 JSON-RPC 请求'))
        continue
      }
      const response = await dispatch(candidate, dispatchOptions, request)
      if (response) responses.push(response)
    }
    if (responses.length === 0) return new Response(null, { status: 202 })
    return jsonResponse(Array.isArray(payload) ? responses : responses[0])
  }
}

export { Resource, Tool, ToolRegistry, createMcpHandler }
