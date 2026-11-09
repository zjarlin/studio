// 第三方插件可引用的组件白名单：`config.component` 是宿主会去解析并加载的路径，
// 因此它是「资产」里唯一能间接触达代码的字段，必须显式收口。
//
// 分两类来源：
// - `platform:*` 平台自带的既有页面（构建期已打进产物，路径来自 import.meta.glob 的固定集合）；
// - `package:*` 插件包自带的资源（随包分发，仍需在平台允许的目录内）。
//
// 内核只做前缀与形态校验，不认识具体业务页面；真正的加载仍由宿主完成。

/**
 * 默认不声明任何平台页面前缀。
 *
 * 哪些路径对应「构建期已打进产物」的页面，只有宿主知道：壳的 glob 根、可复用页面包的 alias、
 * 生成页面的目录约定都随宿主变化。内核因此不内置业务路径清单，由宿主通过 `platformPrefixes`
 * 注入；未注入时一律按「不在允许范围内」拒绝，避免默认放行未经审阅的路径。
 */
export const PLATFORM_COMPONENT_PREFIXES = []

/** 允许随插件包分发的资源目录前缀。 */
export const PACKAGE_COMPONENT_PREFIXES = ['pages/']

/** 组件路径允许的字符：字母数字、下划线、短横线、斜杠、点。 */
const SAFE_COMPONENT = /^[A-Za-z0-9_\-./]+$/

/**
 * 校验一个组件路径是否可被第三方插件引用。
 *
 * 拒绝上跳、绝对路径、协议前缀与非法字符；`allowPlatform` 为 false 时只允许包内资源——
 * 第三方上传走的就是这条更窄的路径，平台自带插件才放开既有页面。
 */
export function validateComponentPath(
  value,
  {
    allowPlatform = true,
    platformPrefixes = PLATFORM_COMPONENT_PREFIXES,
    packagePrefixes = PACKAGE_COMPONENT_PREFIXES
  } = {}
) {
  const raw = String(value ?? '').trim()
  if (!raw) {
    return { ok: false, reason: '组件路径为空' }
  }
  if (raw.startsWith('/') || raw.includes('..') || raw.includes('\\')) {
    return { ok: false, reason: `组件路径不允许绝对路径或上跳：${raw}` }
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) {
    return { ok: false, reason: `组件路径不允许协议前缀：${raw}` }
  }
  if (!SAFE_COMPONENT.test(raw)) {
    return { ok: false, reason: `组件路径含非法字符：${raw}` }
  }
  // 后缀是可选的：壳的解析器会先按原样匹配，再尝试补 `.vue`/`.tsx`；
  // 仓库里既有不带后缀的引用，也有带 `.vue` 的，两者都必须放行。
  const withoutExt = raw.replace(/\.(vue|tsx)$/, '')

  const inPackage = packagePrefixes.some((prefix) => withoutExt.startsWith(prefix))
  if (inPackage) {
    return { ok: true, source: 'package' }
  }
  const inPlatform = platformPrefixes.some((prefix) => withoutExt.startsWith(prefix))
  if (inPlatform && allowPlatform) {
    return { ok: true, source: 'platform' }
  }
  if (inPlatform && !allowPlatform) {
    return { ok: false, reason: `第三方插件不能引用平台既有页面：${raw}` }
  }
  return {
    ok: false,
    reason: `组件路径不在允许范围内：${raw}（平台前缀 ${platformPrefixes.join('、') || '未声明'}；包内前缀 ${packagePrefixes.join('、') || '未声明'}）`
  }
}

/** 校验一组组件路径，返回中文错误列表。 */
export function validateComponentPaths(paths, options) {
  const errors = []
  for (const path of paths ?? []) {
    const result = validateComponentPath(path, options)
    if (!result.ok) {
      errors.push(result.reason)
    }
  }
  return errors
}
