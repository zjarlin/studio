// 运行期配置的归一化：后端下发的 JSON 只是「候选值」，最终形态由这里决定。
//
// 三条规则，顺序固定：
// 1. 只认识 defaults 里声明过的键 —— 白名单，多余字段一律丢弃（后端多塞字段不该影响前端行为）；
// 2. 类型不符的字段回落默认值，绝不让一次配置改动把整页搞崩（`showTagsView: "false"` 不能被当真值）；
// 3. 有 normalizer 的键（如 login）交给各自的归一化器，因为嵌套结构的默认值不能靠浅拷贝补。

/** 运行期配置的内置默认值。品牌文字为空串，由宿主构建期变量补齐（见 `build.mjs`）。 */
export const DEFAULT_RUNTIME_CONFIGURATION = Object.freeze({
  title: '',
  logo: '/logo.svg',
  themeColor: '#409eff',
  locale: 'zh-CN',
  showTagsView: true,
  showFooter: false,
  footer: '',
  login: undefined,
  devtools: undefined
})

const isPlainObject = (value) =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/**
 * 把后端下发的运行期配置收敛成 `defaults` 的形状。
 *
 * @param {unknown} value 后端响应体里的配置对象（可以缺失、可以是任意脏数据）
 * @param {Record<string, unknown>} defaults 期望形状，键集合即白名单
 * @param {Record<string, (value: unknown, fallback: unknown) => unknown>} [normalizers] 需要递归归一化的键
 * @returns {Record<string, unknown>}
 */
export function normalizeRuntimeConfiguration(value, defaults, normalizers = {}) {
  const result = { ...defaults }
  const source = isPlainObject(value) ? value : {}
  for (const key of Object.keys(defaults)) {
    const fallback = defaults[key]
    const normalizer = normalizers[key]
    if (normalizer) {
      result[key] = normalizer(source[key], fallback)
      continue
    }
    if (fallback === undefined) {
      // 没有默认值的键（如 login / devtools）只在有归一化器时才出现在结果里。
      result[key] = source[key]
      continue
    }
    const candidate = source[key]
    if (typeof candidate === typeof fallback) {
      result[key] = candidate
    }
  }
  return result
}

/**
 * DevTools 门控的归一化：`enabled` 必须是布尔，`roles` 必须是非空字符串数组。
 *
 * 一个字段写坏就整段回落，而不是「一半生效」—— 生产 DevTools 能看到全部组件状态，
 * 宁可关掉也不要用半份脏配置去决定谁能打开它。
 */
export function normalizeDevToolsConfiguration(value, fallback) {
  const base = isPlainObject(fallback) ? fallback : {}
  if (!isPlainObject(value)) {
    return base
  }
  const enabled = typeof value.enabled === 'boolean' ? value.enabled : base.enabled
  const roles =
    Array.isArray(value.roles) &&
    value.roles.length > 0 &&
    value.roles.every((role) => typeof role === 'string' && role.trim())
      ? value.roles.map((role) => role.trim())
      : base.roles
  const result = { ...base, enabled, roles }
  // editorLink 是开发者本机信息，允许后端透传（多环境共用一份配置），但形状由前端校验。
  if (value.editorLink !== undefined) {
    result.editorLink = value.editorLink
  }
  return result
}

/** 主题色只接受六位十六进制；写错时回落默认，避免把 CSS 变量写成非法值。 */
export function normalizeThemeColor(value, fallback) {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback
}
