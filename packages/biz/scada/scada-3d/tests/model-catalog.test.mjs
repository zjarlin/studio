import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  MODEL_PAGE_SIZE,
  buildModelCatalog,
  filterModels,
  groupModels,
  pageModels,
  pageOfModel,
  relativePathOf,
  slugOf
} from '../frontend/graphics/model-library/models.core.mjs'

// 素材包在同一个仓库里，直接读磁盘更贴近「实际有哪些文件」：
// 这里不复制一份文件名清单，否则素材增删后用例照样全绿。
// 向上找包目录而不是数 `../`：用例搬家时层级数会静默算错，症状是读到不存在的路径。
function findResourceRoot() {
  let directory = fileURLToPath(new URL('.', import.meta.url))
  for (let depth = 0; depth < 10; depth += 1) {
    const candidate = join(directory, 'studio/packages/biz/scada/scada-resource')
    if (existsSync(join(candidate, 'specs/targets.json'))) return candidate
    const parent = resolve(directory, '..')
    if (parent === directory) break
    directory = parent
  }
  throw new Error('找不到素材包（studio/packages/biz/scada/scada-resource）')
}
const resourceRoot = findResourceRoot()
const globPrefix = '@scada-resource/'

function listGlb() {
  const found = []
  const walk = (dir, rel) => {
    if (!existsSync(dir)) return
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const nextRel = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(join(dir, entry.name), nextRel)
      else if (entry.name.toLowerCase().endsWith('.glb')) found.push(nextRel)
    }
  }
  walk(join(resourceRoot, 'glb'), 'glb')
  return found.sort()
}

const files = listGlb()
const urls = Object.fromEntries(files.map((file) => [globPrefix + file, `/assets/${file.replaceAll('/', '-')}`]))
const targets = JSON.parse(readFileSync(join(resourceRoot, 'specs/targets.json'), 'utf8')).items

test('glob 键 → 素材包相对路径：别名写法与宿主解析后的相对路径都收敛到同一结果', () => {
  // 别名写法（单测、只配了别名的构建）
  assert.equal(relativePathOf(`${globPrefix}glb/pump/x.glb`), 'glb/pump/x.glb')
  // 宿主的真实形状：别名已被解析成文件系统路径，键相对导入者
  assert.equal(
    relativePathOf('../../../scada-resource/glb/pump/x.glb'),
    'glb/pump/x.glb'
  )
  assert.equal(relativePathOf('glb/pump/x.glb'), 'glb/pump/x.glb')
  assert.equal(slugOf(`${globPrefix}glb/tank/vertical-storage-tank.glb`), 'vertical-storage-tank')
  // 切不到 glb 段时只留文件名：宁可归到未分类，也不要把路径段当分类标签
  assert.equal(relativePathOf('somewhere/else/x.glb'), 'x.glb')
  assert.equal(relativePathOf(''), '')
  assert.equal(relativePathOf(undefined), '')
})

test('每个磁盘上的 GLB 都会成为一条素材（含未登记的中间产物）', () => {
  assert.ok(files.length > 0, '素材包里应当有 GLB 文件')
  const models = buildModelCatalog({ urls, targets })
  assert.equal(models.length, files.length)
  assert.deepEqual(
    models.map((model) => model.id).sort(),
    files,
    '清单只补名字，不能决定去留'
  )
})

test('清单里的中文名与分类标签按路径匹配，未登记条目退回文件名', () => {
  const models = buildModelCatalog({ urls, targets })
  const storage = models.find((model) => model.id === 'glb/tank/vertical-storage-tank.glb')
  assert.ok(storage, '立式储罐应当在素材里')
  assert.equal(storage.listed, true)
  assert.equal(storage.cat, 'tank')
  assert.equal(storage.category, '罐体容器')

  const synthetic = buildModelCatalog({
    urls: { [`${globPrefix}glb/tank/unknown-part.glb`]: '/a.glb' },
    targets: []
  })
  assert.equal(synthetic[0].listed, false)
  assert.equal(synthetic[0].name, 'unknown-part')
  assert.equal(synthetic[0].category, '罐体容器')
})

test('宿主的相对路径键仍能对上清单：分类、中文名、已登记标记都不漂移', () => {
  const hostKeys = Object.fromEntries(
    files.map((file) => [`../../../scada-resource/${file}`, `/assets/${file.replaceAll('/', '-')}`])
  )
  const models = buildModelCatalog({ urls: hostKeys, targets })
  const storage = models.find((model) => model.id === 'glb/tank/vertical-storage-tank.glb')
  assert.ok(storage, '宿主路径键应归一到 glb/tank/vertical-storage-tank.glb')
  assert.equal(storage.listed, true, '宿主路径键应能命中清单条目')
  assert.equal(storage.category, '罐体容器', '分类不能退化成路径段')
  assert.equal(models.filter((model) => model.listed).length, files.length)
})

test('同一份 URL 的两个素材不会被合并：按路径去重而不是按 URL', () => {
  const models = buildModelCatalog({
    urls: {
      [`${globPrefix}glb/meter/flowmeter.glb`]: '/same.glb',
      [`${globPrefix}glb/meter/electromagnetic-flowmeter.glb`]: '/same.glb'
    },
    targets: []
  })
  assert.equal(models.length, 2)
})

test('空 URL 的条目被丢弃：占位导出不该在列表里出现一个点不动的模型', () => {
  const models = buildModelCatalog({
    urls: { [`${globPrefix}glb/pump/ghost.glb`]: '' },
    targets: []
  })
  assert.deepEqual(models, [])
})

test('分类分组保持 cat 有序，且组内数量与条目一致', () => {
  const models = buildModelCatalog({ urls, targets })
  const groups = groupModels(models)
  assert.equal(
    groups.reduce((total, group) => total + group.models.length, 0),
    models.length
  )
  const cats = groups.map((group) => group.cat)
  assert.deepEqual(cats, [...cats].sort(), '分组顺序应与排序后的 cat 一致')
  assert.ok(groups.every((group) => group.models.every((model) => model.cat === group.cat)))
})

test('筛选：关键字同时匹配中文名与文件名，分类为精确匹配', () => {
  const models = buildModelCatalog({ urls, targets })
  const bySlug = filterModels(models, { keyword: 'storage-tank' })
  assert.ok(bySlug.some((model) => model.id === 'glb/tank/vertical-storage-tank.glb'))
  assert.ok(bySlug.every((model) => model.slug.includes('storage-tank')))

  const byName = filterModels(models, { keyword: '立式储罐' })
  assert.ok(byName.some((model) => model.name.includes('立式储罐')))

  const byCat = filterModels(models, { cat: 'valve' })
  assert.ok(byCat.length > 0)
  assert.ok(byCat.every((model) => model.cat === 'valve'))

  assert.equal(filterModels(models, { keyword: '   ' }).length, models.length, '纯空白不当作筛选条件')
})

// 左侧清单分页：99 条素材不分页就是 4156px 高的一列，整页被它撑长。
const fixtureModels = (count) =>
  Array.from({ length: count }, (_, index) => ({
    id: `glb/x/m${index + 1}.glb`,
    slug: `m${index + 1}`,
    cat: 'x',
    category: 'x',
    name: `模型 ${index + 1}`,
    listed: true,
    url: `/m${index + 1}.glb`
  }))

test('pageModels 默认每页 12 条，末页只给余数', () => {
  const models = fixtureModels(30)
  const first = pageModels(models, 1)
  assert.equal(first.page, 1)
  assert.equal(first.pageCount, 3)
  assert.equal(first.total, 30)
  assert.equal(first.start, 1)
  assert.equal(first.end, MODEL_PAGE_SIZE)
  assert.equal(first.items[0].id, 'glb/x/m1.glb')
  const last = pageModels(models, 3)
  assert.equal(last.items.length, 6)
  assert.equal(last.start, 25)
  assert.equal(last.end, 30)
})

test('pageModels 页码越界收敛，非法条数回落默认值，空列表仍是一页', () => {
  const models = fixtureModels(20)
  assert.equal(pageModels(models, 99).page, 2)
  assert.equal(pageModels(models, 0).page, 1)
  assert.equal(pageModels(models, Number.NaN).page, 1)
  assert.equal(pageModels(models, 1, 0).items.length, MODEL_PAGE_SIZE)
  assert.equal(pageModels(models, 1, 5).items.length, 5)
  const empty = pageModels([], 3)
  assert.deepEqual(empty.items, [])
  assert.equal(empty.page, 1)
  assert.equal(empty.pageCount, 1)
  assert.equal(empty.start, 0)
  assert.equal(empty.end, 0)
  assert.deepEqual(pageModels(null, 1).items, [])
})

test('pageOfModel 给出素材页；不在清单里返回 0', () => {
  const models = fixtureModels(25)
  assert.equal(pageOfModel(models, 'glb/x/m1.glb'), 1)
  assert.equal(pageOfModel(models, 'glb/x/m12.glb'), 1)
  assert.equal(pageOfModel(models, 'glb/x/m13.glb'), 2)
  assert.equal(pageOfModel(models, 'glb/x/m25.glb'), 3)
  assert.equal(pageOfModel(models, 'glb/x/missing.glb'), 0)
  assert.equal(pageOfModel(models, 'glb/x/m20.glb', 5), 4)
})
