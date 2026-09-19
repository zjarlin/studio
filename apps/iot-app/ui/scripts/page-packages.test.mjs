import assert from 'node:assert/strict'
import { readFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const uiRoot = path.resolve(scriptDirectory, '..')
const workspaceRoot = path.resolve(uiRoot, '../../..')
const studioRoot = path.join(workspaceRoot, 'studio')
const pageExtensions = new Set(['.vue', '.tsx'])
const sourceExtensions = new Set(['.vue', '.tsx', '.ts', '.md'])

async function listDirectories(directory) {
  return (await readdir(directory, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
}

async function isDirectory(directory) {
  try {
    return (await stat(directory)).isDirectory()
  } catch (error) {
    if (error?.code === 'ENOENT') return false
    throw error
  }
}

async function collectFiles(directory, extensions) {
  const files = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(entryPath, extensions)))
      continue
    }
    if (extensions.has(path.extname(entry.name))) files.push(entryPath)
  }
  return files.sort()
}

async function discoverPagePackages() {
  const packages = []
  const systemRoot = path.join(studioRoot, 'lib/system')
  for (const name of await listDirectories(systemRoot)) {
    const uiDirectory = path.join(systemRoot, name, 'ui')
    if (await isDirectory(uiDirectory)) packages.push({ kind: 'system', name, uiDirectory })
  }

  const libraryRoot = path.join(studioRoot, 'lib')
  for (const name of await listDirectories(libraryRoot)) {
    if (!name.startsWith('full-stack-')) continue
    const uiDirectory = path.join(libraryRoot, name, 'ui')
    if (await isDirectory(uiDirectory)) packages.push({ kind: 'full-stack', name, uiDirectory })
  }
  return packages
}

function pageKey(viewsDirectory, file) {
  const relativePath = path.relative(viewsDirectory, file).split(path.sep).join('/')
  return relativePath.replace(/\.(vue|tsx)$/, '')
}

test('宿主发现系统和全栈页面包', async () => {
  const packages = await discoverPagePackages()
  const systemNames = packages
    .filter((pagePackage) => pagePackage.kind === 'system')
    .map((pagePackage) => pagePackage.name)
  const expectedSystemPackages = [
    'agent',
    'area',
    'file',
    'foundation',
    'logger',
    'mail',
    'message',
    'oauth2',
    'sms',
    'tenant',
    'user'
  ]
  assert.deepEqual(systemNames, expectedSystemPackages)

  for (const pagePackage of packages) {
    const entrySource = await readFile(path.join(pagePackage.uiDirectory, 'pages.ts'), 'utf8')
    assert.match(entrySource, /import\.meta\.glob\(['"]\.\/src\/views\/\*\*\/\*\.\{vue,tsx\}['"]\)/)
    await readFile(path.join(pagePackage.uiDirectory, 'README.md'), 'utf8')
  }

  const routerSource = await readFile(path.join(uiRoot, 'src/utils/routerHelper.ts'), 'utf8')
  assert.match(routerSource, /studio\/lib\/system\/\*\/ui\/pages\.ts/)
  assert.match(routerSource, /studio\/lib\/full-stack-\*\/ui\/pages\.ts/)
})

test('页面 component 路径全局唯一', async () => {
  const locations = [{ name: 'application', viewsDirectory: path.join(uiRoot, 'src/views') }]
  for (const pagePackage of await discoverPagePackages()) {
    locations.push({
      name: `${pagePackage.kind}:${pagePackage.name}`,
      viewsDirectory: path.join(pagePackage.uiDirectory, 'src/views')
    })
  }

  const owners = new Map()
  for (const location of locations) {
    for (const file of await collectFiles(location.viewsDirectory, pageExtensions)) {
      const key = pageKey(location.viewsDirectory, file)
      const previousOwner = owners.get(key)
      assert.equal(
        previousOwner,
        undefined,
        `页面路径 ${key} 同时属于 ${previousOwner} 和 ${location.name}`
      )
      owners.set(key, location.name)
    }
  }
})

test('可复用页面保持 Vue 与宿主无关', async () => {
  const forbiddenBrand = /yudao|iocoder|@芋艿|newiot/i
  const reactRuntime =
    /(?:from\s+|require\()\s*['"](?:react|react-dom)['"]|jsxPragma\s*:\s*['"]React['"]/i
  const hostBusinessApi = /@\/api\/(?:equipment|iot)\/|@\/views\/iot\//i

  for (const pagePackage of await discoverPagePackages()) {
    for (const file of await collectFiles(pagePackage.uiDirectory, sourceExtensions)) {
      const source = await readFile(file, 'utf8')
      assert.doesNotMatch(source, forbiddenBrand, `${file} 包含来源品牌`)
      assert.doesNotMatch(source, reactRuntime, `${file} 引入 React 运行时`)
      if (pagePackage.kind === 'system') {
        assert.doesNotMatch(source, hostBusinessApi, `${file} 依赖宿主 IoT API`)
      }
    }
  }
})
