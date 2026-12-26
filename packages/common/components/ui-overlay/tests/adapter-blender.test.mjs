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
