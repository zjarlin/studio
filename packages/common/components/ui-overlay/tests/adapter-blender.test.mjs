import assert from 'node:assert/strict'
import test from 'node:test'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const overlayDir = resolve(here, '..')
const adapterDir = resolve(here, '../../ui-overlay-adapter-blender')
const adapterSource = readFileSync(resolve(adapterDir, 'frontend/index.ts'), 'utf8')
const adapterManifest = JSON.parse(readFileSync(resolve(adapterDir, 'package.json'), 'utf8'))

const pascal = (directory) => directory
  .split('-')
  .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
  .join('')

test('Blender 适配器覆盖无头契约的全部组件与消息服务', () => {
  const contracts = readdirSync(resolve(overlayDir, 'frontend'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('ui-') && entry.name !== 'ui-skin')
    .map((entry) => pascal(entry.name.slice(3)))
    .filter((name) => !['Message', 'MessageBox', 'Notification'].includes(name))
    .sort()
  const mapped = [...adapterSource.matchAll(/^\s{6}([A-Za-z0-9]+): adaptBui/gm)]
    .map((match) => match[1])
    .sort()
  assert.deepEqual(mapped, contracts)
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

const componentsDir = resolve(adapterDir, 'frontend/components')
const stylesSource = readFileSync(resolve(adapterDir, 'frontend/styles.css'), 'utf8')
const componentFiles = readdirSync(componentsDir).filter((name) => /^Bui.*\.vue$/.test(name))
const eachComponent = (predicate) => {
  const matched = []
  const missed = []
  for (const file of componentFiles) {
    const source = readFileSync(resolve(componentsDir, file), 'utf8')
    ;(predicate(source) ? matched : missed).push(file)
  }
  return { matched, missed }
}

test('Blender 皮肤组件只带 bui-* 类，不带 el-* 类（否则 Element Plus 全局样式会串进 Blender 皮肤）', () => {
  const { missed } = eachComponent((source) => !/(?:class="[^"]*\bel-[a-z]|'el-[a-z]|"el-[a-z])/.test(source))
  assert.deepEqual(missed, [], `这些 BUI 组件还带着 Element Plus 类名：${missed.join(', ')}`)
})

test('Blender 皮肤组件的每个 bui-* 类在 styles.css 里都有对应规则（多类名的每个类都要有，不接受「有样式但缺一块」）', () => {
  const defined = new Set([...stylesSource.matchAll(/\.(bui-[a-z0-9_-]+)/g)].map((match) => match[1]))
  const missing = new Map()
  for (const file of componentFiles) {
    const source = readFileSync(resolve(componentsDir, file), 'utf8')
    // 只取模板 class 属性里的类名：`var(--bui-*)`、`data-bui-*`、id 前缀等不算。
    for (const match of source.matchAll(/(?:class="([^"]*)"|:class="\[([^\]]*)\]")/g)) {
      const classes = (match[1] ?? match[2] ?? '').match(/\bbui-[a-z0-9_-]+\b/g) ?? []
      for (const name of classes) {
        if (defined.has(name)) continue
        const list = missing.get(file) ?? []
        list.push(name)
        missing.set(file, list)
      }
    }
  }
  assert.equal(missing.size, 0, `styles.css 缺少这些 bui-* 规则：${[...missing].map(([file, names]) => `${file}: ${[...new Set(names)].join(' ')}`).join('; ')}`)
})

test('Blender 样式把 --el-* 壳层变量对到 BUI 层级色，切到 blender 时壳不会停在浅色主题', () => {
  assert.match(stylesSource, /html\[data-ui-style=['"]blender['"]\]\s*\{/)
  assert.match(stylesSource, /--el-bg-color-page:\s*var\(--bui-bg\)/)
  assert.match(stylesSource, /--el-text-color-primary:\s*var\(--bui-text-strong\)/)
})
