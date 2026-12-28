import assert from 'node:assert/strict'
import test from 'node:test'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const overlayDir = resolve(here, '..')
const adapterDir = resolve(here, '../../ui-overlay-adapter-blender')
const adapterSource = await readFile(resolve(adapterDir, 'frontend/index.ts'), 'utf8')
const adapterManifest = JSON.parse(await readFile(resolve(adapterDir, 'package.json'), 'utf8'))
const stylesSource = await readFile(resolve(adapterDir, 'frontend/styles.css'), 'utf8')
const componentsDir = resolve(adapterDir, 'frontend/components')
const componentFiles = (await readdir(componentsDir)).filter((name) => /^Bui.*\.vue$/.test(name))
const componentSources = await Promise.all(componentFiles.map(async (file) => ({
  file,
  source: await readFile(resolve(componentsDir, file), 'utf8'),
})))
const cascaderSource = componentSources.find((item) => item.file === 'BuiCascader.vue')?.source ?? ''
const treeSelectSource = componentSources.find((item) => item.file === 'BuiTreeSelect.vue')?.source ?? ''

const SKIN_COMPONENT = /useUiSkinComponent\(\s*['"]([A-Za-z0-9]+)['"]\s*\)/

/** 只有真正调用 useUiSkinComponent 的无头组件才是皮肤契约；IconButton 这类无头二次封装不注册皮肤实现。 */
async function skinContracts(): Promise<string[]> {
  const entries = await readdir(resolve(overlayDir, 'frontend'), { withFileTypes: true })
  const names: string[] = []
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith('ui-') || entry.name === 'ui-skin') continue
    const dir = resolve(overlayDir, 'frontend', entry.name)
    const files = (await readdir(dir)).filter((name) => /^Ui.*\.vue$/.test(name))
    for (const file of files) {
      const source = await readFile(resolve(dir, file), 'utf8')
      const match = source.match(SKIN_COMPONENT)
      if (match) names.push(match[1])
    }
  }
  return names.sort()
}

/** 从模板的 class / :class 表达式里取 bui-* 类名；`var(--bui-*)` 是设计令牌，不算类名。 */
function extractBuiClasses(source: string): string[] {
  const names = new Set<string>()
  for (const match of source.matchAll(/(?:class="([^"]*)"|:class="\[([^\]]*)\]")/g)) {
    const raw = (match[1] ?? match[2] ?? '').replace(/var\(--bui-[a-z0-9_-]+\)/g, '')
    for (const name of raw.match(/(?<![-\w])bui-[a-z0-9_-]+/g) ?? []) names.add(name)
  }
  return [...names]
}

function missingClasses(sources: Array<{ file: string; source: string }>, defined: Set<string>) {
  const missing = new Map<string, string[]>()
  for (const { file, source } of sources) {
    for (const name of extractBuiClasses(source)) {
      if (defined.has(name)) continue
      const list = missing.get(file) ?? []
      list.push(name)
      missing.set(file, list)
    }
  }
  return missing
}

function createRandom(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

test('Blender 适配器覆盖无头皮肤契约的全部组件与消息服务', async () => {
  const contracts = await skinContracts()
  const mapped = [...adapterSource.matchAll(/^\s{6}([A-Za-z0-9]+): adaptBui/gm)]
    .map((match) => match[1])
    .sort()
  assert.deepEqual(mapped, contracts)
  assert.equal(contracts.includes('IconButton'), false)
  assert.match(adapterSource, /export function createBlenderSkin\(/)
  assert.match(adapterSource, /name: 'blender'/)
  assert.match(adapterSource, /Message: messageService/)
  assert.match(adapterSource, /MessageBox: messageBoxService/)
  assert.match(adapterSource, /Notification: notificationService/)
})

test('Blender 适配器自包含且默认按激活状态挂载样式', () => {
  assert.match(adapterSource, /from '\.\/components'/)
  assert.match(adapterSource, /from '\.\/message'/)
  assert.match(adapterSource, /import defaultStylesCss from '\.\/styles\.css\?raw'/)
  assert.match(adapterSource, /export function createBlenderSkin\(stylesCss = blenderStylesCss\)/)
  assert.match(adapterSource, /installStyles/)
  assert.equal(adapterManifest.exports['./styles.css'], './frontend/styles.css')
  assert.equal(adapterManifest.exports['./icons'], './frontend/icons.ts')
  assert.equal(adapterManifest.peerDependencies['@zjarlin/scada-blender-ui'], undefined)
})

test('Blender 皮肤组件只带 bui-* 类，不带 el-* 类（否则 Element Plus 全局样式会串进 Blender 皮肤）', () => {
  const missed = componentSources
    .filter(({ source }) => /(?:class="[^"]*\bel-[a-z]|'el-[a-z]|"el-[a-z])/.test(source))
    .map(({ file }) => file)
  assert.deepEqual(missed, [], `这些 BUI 组件还带着 Element Plus 类名：${missed.join(', ')}`)
})

test('Blender 皮肤组件的每个 bui-* 类在 styles.css 里都有对应规则', () => {
  const defined = new Set([...stylesSource.matchAll(/\.(bui-[a-z0-9_-]+)/g)].map((match) => match[1]))
  const missing = missingClasses(componentSources, defined)
  assert.equal(missing.size, 0, `styles.css 缺少这些 bui-* 规则：${[...missing].map(([file, names]) => `${file}: ${[...new Set(names)].join(' ')}`).join('; ')}`)
})

test('bui-* 类提取忽略设计令牌，缺失的类会被报出而不是静默吞掉', () => {
  assert.deepEqual(
    extractBuiClasses('<div class="min-h-[var(--bui-control-h)] hover:bg-[var(--bui-widget-hover)] bui-cascader" />'),
    ['bui-cascader'],
  )
  const reported = missingClasses(
    [{ file: 'Example.vue', source: '<div class="bui-cascader bui-missing" />' }],
    new Set(['bui-cascader']),
  )
  assert.deepEqual(reported.get('Example.vue'), ['bui-missing'])
  assert.equal(reported.has('Other.vue'), false)
})

test('类名提取与缺失判定满足随机输入下的不变量', () => {
  const random = createRandom(20261228)
  for (let round = 0; round < 300; round++) {
    const tokens: string[] = []
    const expected = new Set<string>()
    const count = 1 + Math.floor(random() * 8)
    for (let index = 0; index < count; index++) {
      const kind = Math.floor(random() * 4)
      const suffix = Math.floor(random() * 100000)
      if (kind === 0) {
        const name = `bui-${suffix}`
        tokens.push(name)
        expected.add(name)
      } else if (kind === 1) {
        tokens.push(`min-h-[var(--bui-token-${suffix})]`)
      } else if (kind === 2) {
        tokens.push('hover:bg-[var(--bui-widget-hover)]')
      } else {
        tokens.push(`text-${suffix}px`)
      }
    }
    const source = `<div class="${tokens.join(' ')}" />`
    assert.deepEqual(new Set(extractBuiClasses(source)), expected)
    const sources = [{ file: 'Generated.vue', source }]
    assert.equal(missingClasses(sources, expected).size, 0)
    if (expected.size > 0) {
      const dropped = [...expected][0]
      const shrunk = new Set([...expected].filter((name) => name !== dropped))
      assert.deepEqual(missingClasses(sources, shrunk).get('Generated.vue'), [dropped])
    }
  }
})

test('读取不存在的组件文件会失败，而不是返回空串当通过', async () => {
  await assert.rejects(
    readFile(resolve(componentsDir, 'BuiNotExists.vue'), 'utf8'),
    /ENOENT/,
  )
})

test('BuiCascader 是逐列展开的级联面板，不是原生 select 摊平', () => {
  assert.ok(cascaderSource.length > 0, '缺少 BuiCascader.vue')
  assert.doesNotMatch(cascaderSource, /<select\b/)
  assert.match(cascaderSource, /<Teleport to="body">/)
  assert.match(cascaderSource, /bui-cascader__columns/)
  assert.match(cascaderSource, /<slot :data="node">/)
  assert.match(cascaderSource, /checkStrictly/)
  assert.match(cascaderSource, /expandTrigger/)
  assert.match(cascaderSource, /emitPath/)
  assert.match(cascaderSource, /visible-change/)
})

test('BuiCascader 的 checkStrictly 点击父级只选中不关闭，面板仍可返回上级', () => {
  assert.match(cascaderSource, /function onOptionClick\(node: CascadeNode, level: number\)/)
  // checkStrictly 下父级点击：写入值后保持面板打开并展开子级，而不是 select() 里的 closePanel()；
  // 再点一次同一个父级把子级收回，用户能回到上一级。
  assert.match(cascaderSource, /if \(hasChildren\) \{/)
  assert.match(cascaderSource, /if \(expanded\.value\[level\] !== node\) next\.push\(node\)/)
  // 面板打开/展开子级后把选中项滚进视野，打开时不留在列表顶部。
  assert.match(cascaderSource, /function revealSelected\(\)/)
  assert.match(cascaderSource, /void nextTick\(revealSelected\)/)
})

test('BuiTreeSelect 的弹层挂到 body 并按触发框定位，不再被对话框裁切', () => {
  assert.ok(treeSelectSource.length > 0, '缺少 BuiTreeSelect.vue')
  assert.match(treeSelectSource, /<Teleport to="body">/)
  assert.match(treeSelectSource, /bui-tree-select__panel/)
  assert.match(treeSelectSource, /panelStyle/)
  assert.match(treeSelectSource, /position: 'fixed'/)
})

test('Blender 样式把 --el-* 壳层变量对到 BUI 层级色，切到 blender 时壳不会停在浅色主题', () => {
  assert.match(stylesSource, /html\[data-ui-style=['"]blender['"]\]\s*\{/)
  assert.match(stylesSource, /--el-bg-color-page:\s*var\(--bui-bg\)/)
  assert.match(stylesSource, /--el-text-color-primary:\s*var\(--bui-text-strong\)/)
})
