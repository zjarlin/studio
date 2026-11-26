// 主题切换把 pinia 里的字段名映射成 CSS 变量名，命名风格互转错一位就会静默丢主题。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { humpToUnderline, setCssVar, underlineToHump } from '../frontend/style/css.ts'

test('humpToUnderline 把主题字段名转成 CSS 变量号段', () => {
  assert.equal(humpToUnderline('elColorPrimary'), 'el-color-primary')
  assert.equal(humpToUnderline('tagsViewHeight'), 'tags-view-height')
  assert.equal(humpToUnderline('primary'), 'primary')
})

test('underlineToHump 是 humpToUnderline 的反向映射', () => {
  assert.equal(underlineToHump('el-color-primary'), 'elColorPrimary')
  assert.equal(underlineToHump('tags-view-height'), 'tagsViewHeight')
  assert.equal(underlineToHump(''), '')
})

test('setCssVar 写到给定元素并转字符串', () => {
  const written = new Map()
  const el = { style: { setProperty: (prop, val) => written.set(prop, val) } }
  setCssVar('--tags-view-height', 0, el)
  setCssVar('--el-color-primary-light-3', '#79bbff', el)
  assert.deepEqual([...written], [
    ['--tags-view-height', '0'],
    ['--el-color-primary-light-3', '#79bbff']
  ])
})
