import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import crypto from 'node:crypto'
import { providerNeeds } from './provider-needs.mjs'
import { inspectSourceRouteCapabilities } from './route-capabilities.mjs'
import { withElementPlusStyleDependencies } from './element-plus-styles.mjs'
import { HOST_AUTH_IMPLEMENTATION } from './private-context.mjs'
import { packagePath, packageVersion } from '../lib/packages.mjs'

const root = path.resolve(process.argv[2])
const output = path.resolve(process.argv[3])
const id = process.argv[4]
const routeMode = process.argv[5] ?? 'auto'
if (!['auto', 'host-route', 'none'].includes(routeMode)) { throw new Error('未知页面提供者模式') }
const require = requireFrom(root)
const ts = require('typescript')
const vue = require('@vue/compiler-sfc')
const file = path.join(output, 'adapted', `${id}.json`)
const pack = JSON.parse(fs.readFileSync(file, 'utf8'))
const originals = new Set(pack.files.map((file) => file.path))
const base = '__page_symbols__'
const wrapper = `${base}/Page.vue`
const child = pack.entry
if (child.startsWith('__page_symbols__/')) { throw new Error('提供者已生成，请先重新运行adapt再生成，避免嵌套应用') }
const routeCapabilities = inspectSourceRouteCapabilities(pack.files, { ts, vue })
if (routeCapabilities.unsupported.length) {
  throw new Error('宿主路由门面不支持：' + routeCapabilities.unsupported.join(', '))
}
if (routeMode === 'host-route' && !routeCapabilities.required) {
  throw new Error('页面未声明宿主路由能力，不能安装路由门面')
}
if (routeMode === 'none' && routeCapabilities.required) {
  throw new Error('页面需要宿主路由能力，不能按无路由模式装配')
}
const hostedRoute = routeMode !== 'none' && routeCapabilities.required
const reports = ['adapted-selected-report.json', 'adapted-report.json'].filter((name) => fs.existsSync(path.join(output, name))).flatMap((name) => JSON.parse(fs.readFileSync(path.join(output, name), 'utf8')))
const needsPermission = reports.some((record) => record.id === id && record.requiresPermission) || pack.files.some((file) => file.path.endsWith('/host/permission.ts') || /\$hasPermi|\$hasRole/.test(file.content))
const dataProviders = providerNeeds(pack.files, ts, vue)
const needsHostAuth = pack.files.some((file) => file.path === HOST_AUTH_IMPLEMENTATION)
const needsReady = needsPermission || dataProviders.dict || dataProviders.user || needsHostAuth
const apiAssets = JSON.parse(fs.readFileSync(path.join(output, 'host-api-assets.json'), 'utf8')).assets
const permissionApi = apiAssets.find((asset) => asset.content.transport === 'host' && asset.content.method === 'GET' && asset.content.url === '/system/auth/get-permission-info')
if ((needsPermission || dataProviders.user) && !permissionApi) { throw new Error('缺少真实权限信息接口资产') }
const dictApi = apiAssets.find((asset) => asset.content.transport === 'host' && asset.content.method === 'GET' && asset.content.url === '/system/dict-data/simple-list')
if (dataProviders.dict && !dictApi) { throw new Error('缺少真实精简字典接口资产') }
const iconNames = new Set()
for (const file of pack.files) {
  for (const match of file.content.matchAll(/(?:icon\s*=\s*["']|['"])((?:ep|radix-icons|mdi|ant-design):[a-z0-9-]+)['"]/g)) { iconNames.add(match[1]) }
  // 静态 icon 属性使用真实图标集名，不把 fontisto/carbon 等原页面图标漏成外网请求。
  for (const match of file.content.matchAll(/\bicon\s*(?:=|:)\s*["']([a-z][a-z0-9-]*:[a-z0-9-]+)["']/g)) { iconNames.add(match[1]) }
}
const icons = []
const iconCache = path.join(root, '.page-symbol-cache/iconify')
fs.mkdirSync(iconCache, { recursive: true })
for (const prefix of [...new Set([...iconNames].map((name) => name.split(':')[0]))]) {
  const names = [...iconNames].filter((name) => name.startsWith(`${prefix}:`)).map((name) => name.split(':')[1]).sort()
  const url = `https://api.iconify.design/${prefix}.json?icons=${names.join(',')}`
  const cacheFile = path.join(iconCache, `${crypto.createHash('sha256').update(url).digest('hex')}.json`)
  let source
  if (fs.existsSync(cacheFile)) {
    const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'))
    if (cached.url !== url || crypto.createHash('sha256').update(cached.source).digest('hex') !== cached.sha256) { throw new Error(`图标缓存hash不匹配：${url}`) }
    source = cached.source
  } else {
    const response = await fetch(url, { signal: AbortSignal.timeout(20000) })
    if (!response.ok) { throw new Error(`图标下载失败：${url} ${response.status}`) }
    source = await response.text()
  }
  const data = JSON.parse(source)
  if (data.not_found?.length) { throw new Error(`缺少原始图标：${data.not_found.join(',')}`) }
  if (!fs.existsSync(cacheFile)) { fs.writeFileSync(cacheFile, JSON.stringify({ url, source, sha256: crypto.createHash('sha256').update(source).digest('hex') })) }
  icons.push({ url, sha256: crypto.createHash('sha256').update(source).digest('hex'), data })
}
const sourcePaths = [
  // 词条与端口键都已独立成 `@zjarlin/i18n` 包（ui-kit 不再转发，旧路径删了就是删了）。
  'studio/packages/common/infra-ui/i18n/frontend/messages/index.ts',
  'studio/packages/common/infra-ui/i18n/frontend/messages/zh-CN.ts',
  'studio/packages/common/infra-ui/i18n/frontend/messages/account.ts',
  'studio/packages/common/infra-ui/i18n/frontend/messages/page.ts',
  // 端口键与唯一的解析接缝（零依赖：不把 Cordis / Inversify 打进每个图元包）。
  'studio/packages/common/infra-ui/i18n/shared/index.ts',
  'studio/packages/common/infra-ui/ui-ports/shared/icon-renderer.ts',
  'studio/packages/common/infra/cordis-ext/resolver.ts',
  'studio/packages/common/infra/cordis-ext/frontend/vue.ts',
  'studio/packages/common/infra/cordis-ext/backend/resolver.ts',
  'studio/packages/common/infra/cordis-ext/backend/tokens.ts',
  ...['tokens', 'base', 'element', 'page'].map((name) => `studio/packages/common/infra-ui/ui-theme/styles/${name}.css`),
  'studio/packages/plugin-foundation/std-studio/frontend/plugins/layout/styles/components.css',
  'studio/packages/plugin-foundation/std-studio/frontend/shell.css'
]
const permissionPolicy = 'studio/packages/system/system-permission/shared/index.ts'
const permissionRules = 'studio/packages/common/components/ui-foundation/frontend/value/permission.ts'
const authContract = 'studio/packages/system/system-auth/shared/session.mjs'
const dictContract = 'studio/packages/system/system-dict/shared/index.ts'
const userContract = 'studio/packages/system/system-user/shared/index.ts'
const permissionGates = 'studio/packages/system/system-permission/frontend/host/permission.ts'
if (needsPermission) { sourcePaths.push(permissionGates, permissionPolicy, permissionRules) }
if (dataProviders.dict) { sourcePaths.push(dictContract, 'studio/packages/system/system-dict/shared/dict-data.mjs') }
if (dataProviders.user) { sourcePaths.push(userContract) }
if (needsHostAuth) { sourcePaths.push(HOST_AUTH_IMPLEMENTATION, authContract) }
if (hostedRoute) { sourcePaths.push('studio/packages/biz/scada/scada-host/frontend/host/source-route.mjs') }
const stylePaths = sourcePaths.filter((name) => name.endsWith('.css'))
const compactHostStyles = stylePaths.every((name) => !originals.has(name))
for (const name of sourcePaths) {
  if (compactHostStyles && name.endsWith('.css')) { continue }
  if (!originals.has(name)) { pack.files.push({ path: name, content: fs.readFileSync(path.join(root, name), 'utf8') }) }
}
if (compactHostStyles) {
  const styles = stylePaths.map((name) => {
    const content = fs.readFileSync(path.join(root, name), 'utf8')
    if (/@import\b|url\s*\(/i.test(content)) { throw new Error(`主题样式含相对资源，不能合并：${name}`) }
    return `/* 原始样式：${name} */\n${content}`
  })
  pack.files.push({ path: `${base}/host-styles.css`, content: styles.join('\n') })
}
if (dataProviders.dict || dataProviders.user) {
  pack.files.push({ path: `${base}/data-providers.ts`, content: `import { shallowRef } from 'vue'
${dataProviders.dict ? `import { parseDictDataList } from '../studio/packages/system/system-dict/shared/dict-data.mjs'` : ''}
// Page.vue 将这些端口交给沙箱解析器。
${dataProviders.dict ? `const dictionary = shallowRef<Record<string, any[]>>({})
let pending: Promise<void> | undefined
async function loadDictOptions() {
  if (pending) { return pending }
  pending = (async () => {
    const value = await globalThis.scada.invokeApi('${dictApi.code}', {})
    if (disposed) { return }
    if (!Array.isArray(value) || value.some((item) => !item || typeof item.dictType !== 'string' || !item.dictType.trim() || !['string', 'number', 'boolean'].includes(typeof item.value))) { throw new Error('字典响应结构不正确') }
    dictionary.value = Object.fromEntries(parseDictDataList(value))
  })()
  try { await pending } finally { pending = undefined }
}
export const dictPort = { getDictMap: () => dictionary.value, getDictOptions: (type: string) => dictionary.value[type], loadDictOptions, resetDict: loadDictOptions }` : ''}
${dataProviders.user ? `const profile = shallowRef<any>(null)
export const userPort = { useUserStore: () => ({
  get user() { if (!profile.value) { throw new Error('用户信息尚未就绪') }; return profile.value },
  setUserNicknameAction: (nickname: string) => { if (profile.value) { profile.value = { ...profile.value, nickname } } },
  setUserAvatarAction: (avatar: string) => { if (profile.value) { profile.value = { ...profile.value, avatar } } }
}) }` : ''}
let disposed = false
export async function loadDataProviders(permission: unknown) {
${dataProviders.user ? `  const user = (permission as any)?.user
  if (!user || !['number', 'string'].includes(typeof user.id) || typeof user.nickname !== 'string' || typeof user.avatar !== 'string') { throw new Error('权限响应缺少真实用户资料') }
  profile.value = { ...user }` : ''}
${dataProviders.dict ? '  await loadDictOptions()' : ''}
}
export function clearDataProviders() {
  disposed = true
${dataProviders.dict ? '  dictionary.value = {}' : ''}
${dataProviders.user ? '  profile.value = null' : ''}
}
` })
}
if (needsPermission) {
  const state = `${base}/permission-state.ts`
  pack.files.push({ path: state, content: `import { shallowRef } from 'vue'
const snapshot = shallowRef({ permissions: [] as string[], roles: [] as string[] })
export const getSessionState = () => snapshot.value
export function installPermissionSnapshot(value: unknown) {
  const next = value as { permissions?: unknown; roles?: unknown }
  if (!next || !Array.isArray(next.permissions) || !Array.isArray(next.roles) || !next.permissions.every((item) => typeof item === 'string') || !next.roles.every((item) => typeof item === 'string')) { throw new Error('权限响应结构不正确') }
  snapshot.value = { permissions: [...next.permissions], roles: [...next.roles] }
}
export const clearPermissionSnapshot = () => { snapshot.value = { permissions: [], roles: [] } }
` })
}
const { createGenerator, presetWind3 } = await import(pathToFileURL(require.resolve('unocss')))
const uno = await createGenerator({ presets: [presetWind3()] })
const utility = await uno.generate(pack.files.map((file) => file.content).join('\n'))
pack.files.push({ path: `${base}/utilities.css`, content: utility.css })
const elementPlusTheme = path.join(packagePath(root, 'element-plus', 'theme-chalk'))
const cssNames = new Set(['base'])
for (const file of pack.files) {
  for (const match of file.content.matchAll(/\bEl([A-Z]\w*)\b/g)) {
    const component = match[1].replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
    const name = `el-${component}`
    if (fs.existsSync(path.join(elementPlusTheme, `${name}.css`))) { cssNames.add(name) }
  }
}
const resolvedCssNames = withElementPlusStyleDependencies(cssNames)
for (const name of resolvedCssNames) {
  if (!fs.existsSync(path.join(elementPlusTheme, `${name}.css`))) { resolvedCssNames.delete(name) }
}
const componentStyles = [...resolvedCssNames].sort().map((name) => `import 'element-plus/theme-chalk/${name}.css'`).join('\n')
const hostStyles = compactHostStyles ? "import './host-styles.css'" : stylePaths.map((name) => `import '../${name}'`).join('\n')
const needsPinia = Boolean(pack.npmDependencies.pinia)
const source = `<script setup lang="ts">
import { getCurrentInstance, onMounted, onUnmounted, ref } from 'vue'
${needsPinia ? "import { createPinia, disposePinia } from 'pinia'" : ''}
${hostedRoute ? "import { installSourceRouteProvider } from '../studio/packages/biz/scada/scada-host/frontend/host/source-route.mjs'" : ''}
import { createI18n } from 'vue-i18n'
import { addCollection, renderSVG, scan } from '@iconify/iconify'
import Page from '../${child}'
import { copyMessages } from '../studio/packages/common/infra-ui/i18n/frontend/messages/index.ts'
import { messages as pageMessages } from '../studio/packages/common/infra-ui/i18n/frontend/messages/page.ts'
import { createStaticResolver, installServiceResolver } from '../studio/packages/common/infra/cordis-ext/resolver.ts'
import { useResolverScope } from '../studio/packages/common/infra/cordis-ext/frontend/vue.ts'
import { HOST_I18N } from '../studio/packages/common/infra-ui/i18n/shared/index.ts'
import { HOST_ICON_RENDERER } from '../studio/packages/common/infra-ui/ui-ports/shared/icon-renderer.ts'
${needsHostAuth ? `import { HOST_AUTH } from '../${authContract}'` : ''}
${needsPermission ? `import { HOST_PERMISSION } from '../${permissionPolicy}'
import { createPermissionChecks } from '../${permissionRules}'
import { getSessionState, installPermissionSnapshot, clearPermissionSnapshot } from './permission-state.ts'` : ''}
${dataProviders.dict ? `import { HOST_DICT } from '../${dictContract}'` : ''}
${dataProviders.user ? `import { HOST_USER } from '../${userContract}'` : ''}
${dataProviders.dict || dataProviders.user ? `import { ${dataProviders.dict ? 'dictPort, ' : ''}${dataProviders.user ? 'userPort, ' : ''}loadDataProviders, clearDataProviders } from './data-providers.ts'` : ''}
import './utilities.css'
${componentStyles}
${hostStyles}
// 每个沙箱拥有独立应用提供者；不接触父窗口存储或令牌。
defineOptions({ inheritAttrs: false, __sourceEmits: Page.emits, __sourceProps: Page.props })
const app = getCurrentInstance()!.appContext.app
${needsPinia ? 'const pinia = createPinia()' : ''}
${hostedRoute ? `const routeProvider = installSourceRouteProvider(app, globalThis.scada)
const routeReady = routeProvider.ready
const routeViewKey = routeProvider.viewKey
const routeError = routeProvider.error
onUnmounted(routeProvider.dispose)` : ''}
const i18n = createI18n({ legacy: false, locale: 'zh-CN', flatJson: true, messages: { 'zh-CN': { ...copyMessages(), ...pageMessages } } })
${needsPinia ? 'app.use(pinia)' : ''}

app.use(i18n)
${needsReady ? `const permissionReady = ref(false)
const permissionError = ref('')
const hostAuthError = ref('')
let disposed = false
${needsHostAuth ? `let hostTenantId: string | number | undefined
let hostVisitTenantId: string | number | undefined
let hostHasSession = false
const hostSessionRevision = ref(0)
function normalizeHostTenant(value: unknown) {
  if (value === undefined || value === null || value === '') { return undefined }
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) { return value }
  if (typeof value === 'string' && value.length <= 128 && value.trim() === value && /^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value)) { return value }
  throw new Error('宿主租户标识无效')
}
function applyHostAuth(value: unknown) {
  const snapshot = value as { tenantId?: unknown; visitTenantId?: unknown; hasSession?: unknown; sessionRevision?: unknown; canSetVisitTenant?: unknown }
  if (!snapshot || typeof snapshot.hasSession !== 'boolean' || !Number.isSafeInteger(snapshot.sessionRevision) || Number(snapshot.sessionRevision) < 0 || typeof snapshot.canSetVisitTenant !== 'boolean') { throw new Error('宿主鉴权上下文结构不正确') }
  hostTenantId = normalizeHostTenant(snapshot.tenantId)
  hostVisitTenantId = normalizeHostTenant(snapshot.visitTenantId)
  hostHasSession = snapshot.hasSession
  hostSessionRevision.value = Number(snapshot.sessionRevision)
}
async function loadHostAuth() { applyHostAuth(await globalThis.scada.hostAuth('snapshot')) }
const hostAuthPort = {
  getAccessToken: () => undefined,
  getTenantId: () => hostTenantId,
  getVisitTenantId: () => hostVisitTenantId ?? hostTenantId,
  setVisitTenantId: (value: string | number) => {
    hostAuthError.value = ''
    void globalThis.scada.hostAuth('setVisitTenantId', { tenantId: value }).then(applyHostAuth).catch((error) => {
      hostAuthError.value = error instanceof Error ? error.message : String(error)
    })
  },
  hasSession: () => hostHasSession,
  sessionRevision: hostSessionRevision
}` : ''}
${needsPermission ? `clearPermissionSnapshot()
const { checkPermi, checkRole } = createPermissionChecks(getSessionState, () => false)
const hostPermissionPort = { checkPermi, checkRole }
app.config.globalProperties.$hasPermi = checkPermi
app.config.globalProperties.$hasRole = checkRole` : ''}
onMounted(async () => {
  try {
    ${needsHostAuth ? 'await loadHostAuth()' : ''}
    const permission = ${needsPermission || dataProviders.user ? `await globalThis.scada.invokeApi('${permissionApi.code}', {})` : 'undefined'}
    if (disposed) { return }
    ${needsPermission ? 'installPermissionSnapshot(permission)' : ''}
    ${dataProviders.dict || dataProviders.user ? 'await loadDataProviders(permission)' : ''}
    if (disposed) { return }
    permissionReady.value = true
  } catch (error) { if (!disposed) { permissionError.value = error instanceof Error ? error.message : String(error) } }
})
onUnmounted(() => { disposed = true; ${needsPermission ? 'clearPermissionSnapshot();' : ''} ${dataProviders.dict || dataProviders.user ? 'clearDataProviders();' : ''} ${needsHostAuth ? 'hostTenantId = undefined; hostVisitTenantId = undefined; hostHasSession = false; hostSessionRevision.value = 0;' : ''} })` : ''}
// 沙箱内的端口消费者共用这份绑定表。
const resolver = createStaticResolver([
  [HOST_I18N, { translate: (key: string) => String(i18n.global.t(key)), locale: () => 'zh-CN' }],
  [HOST_ICON_RENDERER, { renderSVG }]${needsHostAuth ? ',\n  [HOST_AUTH, hostAuthPort]' : ''}${needsPermission ? ',\n  [HOST_PERMISSION, hostPermissionPort]' : ''}${dataProviders.dict ? ',\n  [HOST_DICT, dictPort]' : ''}${dataProviders.user ? ',\n  [HOST_USER, userPort]' : ''}
])
useResolverScope(resolver)
onUnmounted(installServiceResolver(resolver))
for (const collection of ${JSON.stringify(icons.map((item) => item.data))}) { addCollection(collection) }
onMounted(() => scan())
${needsPinia ? 'onUnmounted(() => disposePinia(pinia))' : ''}
</script>
<template><main class="page-source-adapter">${hostedRoute ? `${needsReady ? '<p v-if="permissionError || hostAuthError" role="alert">{{ permissionError || hostAuthError }}</p>' : ''}<p ${needsReady ? 'v-else-if' : 'v-if'}="routeError" role="alert">{{ routeError }}</p><Page v-else-if="${needsReady ? 'permissionReady && ' : ''}routeReady" :key="routeViewKey" v-bind="$attrs" /><p v-else role="status">等待宿主页面上下文</p>` : needsReady ? '<p v-if="permissionError || hostAuthError" role="alert">{{ permissionError || hostAuthError }}</p><Page v-else-if="permissionReady" v-bind="$attrs" />' : '<Page v-bind="$attrs" />'}</main></template>
<style>.page-source-adapter{min-height:100%;padding:12px;box-sizing:border-box;background:var(--el-bg-color-page,#f5f7fa);color:var(--el-text-color-primary,#303133)}</style>`
pack.files.push({ path: wrapper, content: source })
pack.entry = wrapper
for (const name of ['element-plus', ...(needsPinia ? ['pinia'] : []), ...(hostedRoute ? ['vue-router'] : []), 'vue-i18n', '@iconify/iconify']) { pack.npmDependencies[name] = packageVersion(root, name) }
fs.writeFileSync(file, JSON.stringify(pack))
fs.writeFileSync(path.join(output, `${id}-providers.json`), JSON.stringify({ originalEntry: child, generatedEntry: wrapper, icons: icons.map(({ data, ...entry }) => entry), styles: [...resolvedCssNames].sort(), utilitySha256: crypto.createHash('sha256').update(utility.css).digest('hex'), sourceProvenance: sourcePaths.map((name) => ({ path: name, sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(root, name))).digest('hex') })), localeSource: 'studio/packages/common/infra-ui/i18n/frontend/messages/index.ts', localRoute: null, routeProvider: hostedRoute ? 'host-route-facade' : 'none', routeCapabilities, dataProviders: { ...dataProviders, dictApiCode: dataProviders.dict ? dictApi.code : null, userSource: dataProviders.user ? '/system/auth/get-permission-info#user' : null }, hostAuth: needsHostAuth ? { transport: 'postMessage', methods: ['snapshot', 'setVisitTenantId'], fields: ['tenantId', 'visitTenantId', 'hasSession', 'sessionRevision', 'canSetVisitTenant'], role: 'super_admin', identityChange: 'sandbox-recreated' } : null, permission: needsPermission ? { apiCode: permissionApi.code, checksSource: permissionPolicy, initialState: 'deny', identityChange: 'sandbox-recreated' } : null, crossPageNavigation: hostedRoute ? 'host-router-authorized' : 'not-required', credentialAccess: false }, null, 2))
console.log(JSON.stringify({ entry: child, files: pack.files.length, styles: resolvedCssNames.size, icons: iconNames.size }))
