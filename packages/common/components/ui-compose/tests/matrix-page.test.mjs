// 集合页分页纯逻辑单测：关键词筛选、小节拍平、分页落点、页码收敛与定位。
import test from 'node:test'
import assert from 'node:assert/strict'
import fc from 'fast-check'
import {
  MATRIX_PAGE_SIZE,
  MATRIX_PAGE_SIZES,
  filterMatrixItems,
  flattenMatrixSections,
  indexOfMatrixItem,
  matchesMatrixKeyword,
  pageMatrixSections,
  pageOfMatrixItem
} from '../frontend/components/high-level/matrix-page/matrix-page.mjs'

const item = (key, label = key, extra = {}) => ({ key, label, ...extra })
const section = (key, items, groups) => ({ key, label: key, items, ...(groups ? { groups } : {}) })

test('关键词：空串原样返回同一组引用，空白词表不触发过滤', () => {
  const items = [item('a'), item('b')]
  assert.equal(filterMatrixItems(items, ''), items)
  assert.equal(filterMatrixItems(items, '   \u3000 '), items)
  // 非数组输入不抛，按空集处理。
  assert.deepEqual(filterMatrixItems(null, 'x'), [])
  assert.deepEqual(filterMatrixItems('nope', 'x'), [])
})

test('关键词：多词「与」关系，可分散命中名称 / 标识 / 分类 / 分组', () => {
  const item = { key: 'inlet_ph', label: '进水 pH', category: 'water', categoryLabel: '水质', group: 'basin', groupLabel: '池体' }
  assert.equal(matchesMatrixKeyword(item, 'ph 水质'), true)
  assert.equal(matchesMatrixKeyword(item, 'ph 阀门'), false)
  // 大小写不敏感；未命中任何字段的查询必须筛掉。
  assert.equal(matchesMatrixKeyword(item, 'INLET'), true)
  assert.equal(matchesMatrixKeyword(item, 'zzz'), false)
  // 全是空白的查询视作不筛。
  assert.equal(matchesMatrixKeyword(item, ' \t '), true)
})

test('分页：空结果仍是一页，区间是 0–0，页数永不小于 1', () => {
  const view = pageMatrixSections([], 1, 24)
  assert.deepEqual(view.items, [])
  assert.deepEqual(view.sections, [])
  assert.equal(view.page, 1)
  assert.equal(view.pageCount, 1)
  assert.equal(view.total, 0)
  assert.equal(view.start, 0)
  assert.equal(view.end, 0)
})

test('分页：越界与非法页码收敛到合法区间，非法每页条数回落默认值', () => {
  const sections = [section('s', Array.from({ length: 30 }, (_, i) => item(`k${i}`)))]
  // 负页码 / 0 / NaN / 非整数：都收敛到第 1 页。
  for (const page of [-5, 0, Number.NaN, 'abc']) {
    const view = pageMatrixSections(sections, page, 12)
    assert.equal(view.page, 1, `page=${String(page)} 应收敛到 1`)
  }
  // 大页码：收敛到最后一页，不会返回空页。
  const last = pageMatrixSections(sections, 999, 12)
  assert.equal(last.page, last.pageCount)
  assert.equal(last.page, 3)
  assert.equal(last.items.length, 6)
  // 非法每页条数（0 / 负 / 小数）回落默认档位。
  for (const size of [0, -3, 2.5, Number.NaN]) {
    assert.equal(pageMatrixSections(sections, 1, size).items.length, MATRIX_PAGE_SIZE)
  }
})

test('分页：分组顺序决定渲染顺序，页边界落在拍平后的顺序上', () => {
  const sections = [
    section('a', [], [
      { key: 'a1', label: 'a1', items: [item('a1-1'), item('a1-2')] },
      { key: 'a2', label: 'a2', items: [item('a2-1')] }
    ]),
    section('b', [item('b-1'), item('b-2')])
  ]
  assert.deepEqual(
    flattenMatrixSections(sections).map((entry) => entry.key),
    ['a1-1', 'a1-2', 'a2-1', 'b-1', 'b-2']
  )
  // 每页 2 条：第 1 页是 a1-1 / a1-2；第 2 页只剩 a2-1 与 b-1；空小节不出现。
  const first = pageMatrixSections(sections, 1, 2)
  assert.deepEqual(first.items.map((entry) => entry.key), ['a1-1', 'a1-2'])
  assert.equal(first.sections.length, 1)
  assert.equal(first.sections[0].key, 'a')
  assert.deepEqual(first.sections[0].groups.map((g) => g.key), ['a1'])

  const second = pageMatrixSections(sections, 2, 2)
  assert.deepEqual(second.items.map((entry) => entry.key), ['a2-1', 'b-1'])
  assert.deepEqual(second.sections.map((s) => s.key), ['a', 'b'])
  // 本页没有条目的二级分组（a1）不出现在页里。
  assert.deepEqual(second.sections[0].groups.map((g) => g.key), ['a2'])
})

test('定位：条目下标与页码；找不到返回 -1 / 0，不会被分页边界误导', () => {
  const sections = [section('s', Array.from({ length: 25 }, (_, i) => item(`k${i}`)))]
  const flat = flattenMatrixSections(sections)
  assert.equal(indexOfMatrixItem(flat, (entry) => entry.key === 'k0'), 0)
  assert.equal(indexOfMatrixItem(flat, (entry) => entry.key === 'k24'), 24)
  assert.equal(indexOfMatrixItem(flat, (entry) => entry.key === 'missing'), -1)
  assert.equal(pageOfMatrixItem(flat, (entry) => entry.key === 'k0', 12), 1)
  assert.equal(pageOfMatrixItem(flat, (entry) => entry.key === 'k12', 12), 2)
  assert.equal(pageOfMatrixItem(flat, (entry) => entry.key === 'missing', 12), 0)
  // 空输入与非法 size 的行为。
  assert.equal(pageOfMatrixItem([], () => true, 12), 0)
  assert.equal(pageOfMatrixItem(flat, (entry) => entry.key === 'k24', 0), Math.floor(24 / MATRIX_PAGE_SIZE) + 1)
})

test('属性：任意条目任意页，每页都完整覆盖全部条目且各页互不重叠', () => {
  const entryArb = fc.record({ key: fc.string({ minLength: 1, maxLength: 6 }), label: fc.string() })
  fc.assert(
    fc.property(
      fc.array(entryArb, { maxLength: 40 }),
      fc.integer({ min: 1, max: 48 }),
      fc.integer({ min: -100, max: 100 }),
      (entries, size, page) => {
        const sections = [section('s', entries)]
        const view = pageMatrixSections(sections, page, size)
        assert.equal(view.total, entries.length)
        assert.equal(view.pageCount, Math.max(1, Math.ceil(entries.length / size)))
        assert.ok(view.page >= 1 && view.page <= view.pageCount)
        const flat = flattenMatrixSections(sections)
        // 本页切片与拍平顺序逐条一致。
        const start = (view.page - 1) * size
        assert.deepEqual(view.items, flat.slice(start, start + size))
        // 逐页遍历：拼起来正好是全部条目（无漏、无重复）。
        const collected = []
        for (let p = 1; p <= view.pageCount; p++) {
          collected.push(...pageMatrixSections(sections, p, size).items)
        }
        assert.deepEqual(collected, flat)
        // 区间边界与总数一致；空列表两端为 0。
        if (entries.length === 0) {
          assert.equal(view.start, 0)
          assert.equal(view.end, 0)
        } else {
          assert.equal(view.end - view.start + 1, view.items.length)
          assert.ok(view.start >= 1 && view.end <= entries.length)
        }
      }
    ),
    { numRuns: 300 }
  )
})

test('属性：关键词过滤结果必须是原条目的子集，且每条都真的命中', () => {
  const entryArb = fc.record({
    key: fc.string({ maxLength: 8 }),
    label: fc.string({ maxLength: 8 }),
    group: fc.string({ maxLength: 4 })
  })
  fc.assert(
    fc.property(fc.array(entryArb, { maxLength: 30 }), fc.string({ maxLength: 4 }), (entries, keyword) => {
      const filtered = filterMatrixItems(entries, keyword)
      assert.ok(filtered.length <= entries.length)
      for (const entry of filtered) {
        assert.ok(entries.includes(entry))
        assert.equal(matchesMatrixKeyword(entry, keyword), true)
      }
      // 空关键词必须是同一引用（不复制、不筛）。
      assert.equal(filterMatrixItems(entries, ''), entries)
    }),
    { numRuns: 200 }
  )
})

test('页码档位是递增的正整数，默认档在档位里', () => {
  assert.ok(MATRIX_PAGE_SIZES.length >= 1)
  assert.ok(MATRIX_PAGE_SIZES.every((size) => Number.isInteger(size) && size > 0))
  assert.ok(MATRIX_PAGE_SIZES.includes(MATRIX_PAGE_SIZE))
  for (let i = 1; i < MATRIX_PAGE_SIZES.length; i++) {
    assert.ok(MATRIX_PAGE_SIZES[i] > MATRIX_PAGE_SIZES[i - 1])
  }
})
