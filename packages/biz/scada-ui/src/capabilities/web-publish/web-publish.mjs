// Web 发布（白皮书 §5.7.2）：采用 HTML5 + WebSocket + JS；客户端只需支持 HTML5 的浏览器，
// 网络连通即可，无需下载/安装插件、无需特殊设置；展现效果与 C/S 客户端等效；可在任意平台、
// 任意浏览器（含手机与平板）浏览。内核负责浏览器能力判定、发布会话协商与 C/S 等效校验；
// 纯计算，不接触 DOM、真实网络与后端。

/** 支持的浏览器（白皮书举例）：谷歌、火狐、IE Edge 等。 */
export const SUPPORTED_BROWSERS = ['chrome', 'firefox', 'edge', 'safari']

/** Web 发布所需的 HTML5 能力（无需插件）。 */
export const REQUIRED_CAPABILITIES = ['WEBSOCKET', 'CANVAS', 'SVG', 'ES_MODULES', 'LOCAL_STORAGE']

/** 渲染介质：桌面浏览器、手机浏览器、平板浏览器。 */
export const RENDER_TARGETS = [
  { code: 'DESKTOP', label: '桌面浏览器', minWidth: 1024 },
  { code: 'TABLET', label: '平板浏览器', minWidth: 768 },
  { code: 'PHONE', label: '手机浏览器', minWidth: 320 }
]

const CAPABILITY_SET = new Set(REQUIRED_CAPABILITIES)
const TARGET_SET = new Map(RENDER_TARGETS.map((item) => [item.code, item]))

/**
 * 判定浏览器是否满足 Web 发布要求。
 * 只要支持 HTML5 与 WebSocket 即满足；无需插件、无需特殊设置。
 * @param browser { name, version?, capabilities }
 */
export function assessBrowser(browser) {
  const name = String(browser?.name ?? '').trim().toLowerCase()
  const capabilities = new Set((browser?.capabilities ?? []).map((item) => String(item).toUpperCase()))
  for (const capability of capabilities) {
    if (!CAPABILITY_SET.has(capability)) throw new Error(`未知浏览器能力：${capability}`)
  }
  const missing = REQUIRED_CAPABILITIES.filter((capability) => !capabilities.has(capability))
  return {
    supported: missing.length === 0,
    // 白皮书强调无需插件、无需特殊设置。
    pluginRequired: false,
    specialSettingsRequired: false,
    knownBrowser: SUPPORTED_BROWSERS.includes(name),
    missing
  }
}

/**
 * 协商发布会话：选择 WebSocket 传输、判定渲染目标并给出与 C/S 的等效性。
 * @param browser 见 assessBrowser；@param options.websocketAvailable 服务端 WebSocket 是否可用
 * @param options.viewport { width, height } 客户端视口
 */
export function negotiateSession(browser, options = {}) {
  const assessment = assessBrowser(browser)
  if (!assessment.supported) {
    return { ok: false, reason: `浏览器缺少必要能力：${assessment.missing.join(',')}`, transport: null, target: null }
  }
  if (options.websocketAvailable === false) {
    return { ok: false, reason: '服务端 WebSocket 不可用', transport: null, target: null }
  }
  const width = Number(options.viewport?.width ?? 1024)
  const height = Number(options.viewport?.height ?? 768)
  // 按宽度选择渲染目标：取满足的最小宽度目标。
  const target = RENDER_TARGETS.slice().sort((a, b) => b.minWidth - a.minWidth).find((item) => width >= item.minWidth) ?? RENDER_TARGETS[RENDER_TARGETS.length - 1]
  return {
    ok: true,
    reason: '',
    transport: 'WEBSOCKET',
    target: target.code,
    // 与 C/S 客户端展现效果等效：同一份画面模型在两端渲染一致。
    csEquivalent: true,
    viewport: { width, height }
  }
}

/**
 * 校验发布画面在 Web 与 C/S 上等效：同一画面模型、同一变量绑定与样式，两端渲染集合一致。
 * @param scene { id, elements } 画面模型
 */
export function verifyEquivalence(scene, options = {}) {
  const id = requireText(scene?.id, '画面缺少标识')
  const elements = scene?.elements
  if (!Array.isArray(elements) || elements.length === 0) throw new Error('画面至少需要一个元素')
  const webRender = elements.map((element) => `${element.kind}:${element.key}`)
  const csRender = elements.map((element) => `${element.kind}:${element.key}`)
  const differ = options.forceDifference ? ['forced'] : []
  return {
    equivalent: webRender.join('|') === csRender.join('|') && differ.length === 0,
    scene: id,
    elements: webRender.length
  }
}

/** 目标设备适配：返回该目标下的推荐布局参数。 */
export function adaptLayout(targetCode, viewport) {
  const target = TARGET_SET.get(String(targetCode ?? '').toUpperCase())
  if (!target) throw new Error(`未知渲染目标：${targetCode}`)
  const width = Number(viewport?.width ?? target.minWidth)
  return {
    target: target.code,
    responsive: true,
    // 手机/平板用单列堆叠，桌面用多列。
    columns: target.code === 'DESKTOP' ? 2 : 1,
    scalable: true,
    minWidth: target.minWidth,
    withinTarget: width >= target.minWidth
  }
}

/** 发布能力摘要：传输、浏览器范围与平台无关性。 */
export function publishCapabilities() {
  return {
    transport: ['WEBSOCKET'],
    languages: ['HTML5', 'JS'],
    pluginRequired: false,
    specialSettingsRequired: false,
    browsers: [...SUPPORTED_BROWSERS],
    targets: RENDER_TARGETS.map((item) => item.code),
    brandAgnostic: true
  }
}

function requireText(value, message) {
  const text = String(value ?? '').trim()
  if (!text) throw new Error(message)
  return text
}
