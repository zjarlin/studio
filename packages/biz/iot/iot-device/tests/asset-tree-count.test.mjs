/**
 * 产品栏计数与截断提示。
 *
 * 这一组守的是评审里的 P0：产品树一次只取 `pageSize` 行，旧实现把「返回数组的
 * 长度」当总数，250 个产品的租户在标题上看到的是「200 个产品」——用户既看不到
 * 第 201 个，也没有任何提示说还有。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { productCountLabel, selectionWhenFiltered } from '../frontend/views/iot/assets/asset-tree.mjs'

test('没有命中时不出计数', () => {
  assert.equal(productCountLabel(0, 0), '')
})

test('全部显示时只给总数', () => {
  assert.equal(productCountLabel(3, 3), '3 个产品')
})

test('分类筛选后显示「可见 / 命中」，不谎称总数', () => {
  assert.equal(productCountLabel(2, 5), '2 / 5（已截断）')
})

test('服务端截断时如实标注，不把 200 说成全部', () => {
  // 250 个产品、pageSize 200：旧实现返回「200 个产品」，这里必须是「已截断」。
  assert.equal(productCountLabel(200, 250), '200 / 250（已截断）')
})

test('命中数小于可见数（服务端截断）时同样给出比例与截断标记', () => {
  assert.equal(productCountLabel(4, 4), '4 个产品')
  assert.equal(productCountLabel(1, 4), '1 / 4（已截断）')
})

test('关键词搜索保留选中：命中列表里没有选中产品也不清空右栏', () => {
  assert.equal(
    selectionWhenFiltered([{ id: '2', name: '加药泵' }], '1', { keyword: '加药' }),
    '1'
  )
})

test('清空关键词后，选中产品确实不存在才丢弃', () => {
  assert.equal(selectionWhenFiltered([{ id: '2', name: '加药泵' }], '1'), '')
  assert.equal(selectionWhenFiltered([{ id: '2', name: '加药泵' }], '2'), '2')
})
