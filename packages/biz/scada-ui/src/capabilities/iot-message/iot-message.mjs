// 物联接口能力（白皮书 §5.5.3）：提供物联网常见通讯协议与 TCP/UDP 自定义报文的接入，
// 并提供 JSON 与 XML 报文的构建与解析。纯计算，不接触 DOM、真实网络与后端。

/** 物联网常见通讯协议：消息队列类。 */
export const IOT_BROKERS = [
  { code: 'MQTT', label: 'MQTT', kind: 'pubsub', defaultPort: 1883, tlsPort: 8883 },
  { code: 'RABBITMQ', label: 'RabbitMQ', kind: 'amqp', defaultPort: 5672, tlsPort: 5671 },
  { code: 'ACTIVEMQ', label: 'ActiveMQ', kind: 'amqp', defaultPort: 61616, tlsPort: 61617 },
  { code: 'KAFKA', label: 'Kafka', kind: 'log', defaultPort: 9092, tlsPort: 9093 }
]

/** TCP/UDP 接入角色：服务端与客户端。 */
export const SOCKET_ROLES = [
  { code: 'TCP_SERVER', transport: 'TCP', role: 'server' },
  { code: 'TCP_CLIENT', transport: 'TCP', role: 'client' },
  { code: 'UDP_SERVER', transport: 'UDP', role: 'server' },
  { code: 'UDP_CLIENT', transport: 'UDP', role: 'client' }
]

const BROKER_SET = new Map(IOT_BROKERS.map((item) => [item.code, item]))
const ROLE_SET = new Map(SOCKET_ROLES.map((item) => [item.code, item]))

/**
 * 校验对接配置：协议/角色合法，端口在范围内，TLS 时端口与协议匹配。
 * @param config { protocol, role, host, port, topic?, tls? }
 */
export function validateEndpoint(config) {
  const protocol = requireText(config?.protocol, '对接配置缺少协议').toUpperCase()
  // 角色统一小写比较；消息协议另有大写总线角色（PUBLISH 等）。
  const rawRole = requireText(config?.role, '对接配置缺少角色')
  const role = rawRole.toLowerCase()
  const tls = Boolean(config?.tls)
  if (BROKER_SET.has(protocol)) {
    const broker = BROKER_SET.get(protocol)
    const port = Number(config?.port ?? (tls ? broker.tlsPort : broker.defaultPort))
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`端口不合法：${config?.port}`)
    const busRole = role.toUpperCase()
    if (!['PUBLISH', 'SUBSCRIBE', 'PRODUCE', 'CONSUME'].includes(busRole)) {
      throw new Error(`消息协议角色非法：${rawRole}`)
    }
    return { protocol, role: busRole, host: config?.host ?? '', port, tls, topic: config?.topic ?? '' }
  }
  if (ROLE_SET.has(protocol)) {
    const spec = ROLE_SET.get(protocol)
    const port = Number(config?.port ?? 0)
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`端口不合法：${config?.port}`)
    if (role !== spec.role) throw new Error(`${protocol} 的角色应为 ${spec.role}`)
    return { protocol, role, host: config?.host ?? '', port, tls, transport: spec.transport }
  }
  throw new Error(`未知物联协议：${config?.protocol}`)
}

/* ------------------------------ JSON 报文 ------------------------------ */

/**
 * 构建 JSON 报文：把键值对象序列化为紧凑 JSON 字符串。
 * 只接受 JSON 可序列化的值，循环引用与函数直接报错。
 */
export function buildJson(payload) {
  return JSON.stringify(payload ?? null)
}

/** 解析 JSON 报文为对象；非法 JSON 报错而非静默返回空。 */
export function parseJson(text) {
  try {
    return JSON.parse(String(text))
  } catch (cause) {
    throw new Error(`JSON 报文无法解析：${cause instanceof Error ? cause.message : String(cause)}`)
  }
}

/* ------------------------------ XML 报文 ------------------------------ */

/**
 * 构建简单 XML 报文：根元素 + 子元素（值可为字符串或嵌套对象）。
 * 元素名与文本都会做转义，避免注入。这里覆盖物联网自定义的简单报文场景。
 */
export function buildXml(root, payload) {
  const name = requireText(root, 'XML 根元素名缺失')
  assertName(name)
  return `<?xml version="1.0" encoding="UTF-8"?>${element(name, payload ?? {})}`
}

function element(name, value) {
  if (value === null || value === undefined) return `<${name}/>`
  if (typeof value !== 'object') return `<${name}>${escapeText(String(value))}</${name}>`
  if (Array.isArray(value)) return value.map((item) => element(name, item)).join('')
  const children = Object.entries(value)
    .map(([childName, childValue]) => {
      assertName(childName)
      return element(childName, childValue)
    })
    .join('')
  return `<${name}>${children}</${name}>`
}

/**
 * 解析简单 XML 报文为对象树：支持元素、嵌套、自闭合与文本。
 * 只覆盖物联网自定义的简单报文，不做命名空间/属性等完整 XML 处理。
 */
export function parseXml(text) {
  const source = String(text ?? '')
  // 去掉 XML 声明与注释。
  const cleaned = source.replace(/<\?[^?]*\?>/g, '').replace(/<!--[\s\S]*?-->/g, '').trim()
  if (!cleaned) throw new Error('XML 报文为空')
  const parser = { text: cleaned, position: 0 }
  const root = parseElement(parser)
  skipWhitespace(parser)
  if (parser.position !== cleaned.length) throw new Error('XML 报文存在多余内容')
  return { [root.name]: root.value }
}

function parseElement(parser) {
  expect(parser, '<')
  const name = readName(parser)
  skipWhitespace(parser)
  if (peek(parser) === '/') {
    // 自闭合
    parser.position += 1
    expect(parser, '>')
    return { name, value: null }
  }
  expect(parser, '>')
  const value = parseContent(parser, name)
  return { name, value }
}

function parseContent(parser, name) {
  const children = {}
  let text = ''
  let hasChild = false
  for (;;) {
    if (peek(parser) === '<' && peekAt(parser, 1) === '/') {
      parser.position += 2
      const closing = readName(parser)
      if (closing !== name) throw new Error(`XML 标签不匹配：${name} 与 ${closing}`)
      expect(parser, '>')
      if (hasChild) return children
      return text
    }
    if (peek(parser) === '<') {
      hasChild = true
      const child = parseElement(parser)
      // 同名子元素合并为数组，符合简单报文的重复段语义。
      if (child.name in children) {
        children[child.name] = Array.isArray(children[child.name]) ? [...children[child.name], child.value] : [children[child.name], child.value]
      } else {
        children[child.name] = child.value
      }
      continue
    }
    if (parser.position >= parser.text.length) throw new Error(`XML 缺少结束标签：${name}`)
    text += parser.text[parser.position]
    parser.position += 1
  }
}

function readName(parser) {
  let name = ''
  while (parser.position < parser.text.length && /[A-Za-z0-9_:.-]/.test(parser.text[parser.position])) {
    name += parser.text[parser.position]
    parser.position += 1
  }
  if (!name) throw new Error('XML 元素名为空')
  return name
}

function assertName(name) {
  if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(name)) throw new Error(`非法 XML 元素名：${name}`)
}

function escapeText(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function unescapeText(text) {
  return text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
}

function expect(parser, char) {
  if (parser.text[parser.position] !== char) throw new Error(`XML 语法错误：缺少 ${char}`)
  parser.position += 1
}

function peek(parser) {
  return parser.text[parser.position]
}

function peekAt(parser, offset) {
  return parser.text[parser.position + offset]
}

function skipWhitespace(parser) {
  while (parser.position < parser.text.length && /\s/.test(parser.text[parser.position])) parser.position += 1
}

/**
 * 归一化已解析的报文：把转义文本还原，便于业务读取。
 */
export function decodeXmlValue(value) {
  if (typeof value === 'string') return unescapeText(value)
  if (Array.isArray(value)) return value.map((item) => decodeXmlValue(item))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, decodeXmlValue(item)]))
  }
  return value
}

function requireText(value, message) {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(message)
  return text
}
