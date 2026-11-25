// 启动横幅是「主题色 → console 样式字符串」的映射，颜色写错只会静默变成默认色。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pretty, prettyPrimary, typeColor } from '../frontend/utils/logger.ts'

test('typeColor 覆盖六种语义色，未知值退回 default', () => {
  assert.equal(typeColor('primary'), '#2d8cf0')
  assert.equal(typeColor('success'), '#19be6b')
  assert.equal(typeColor('warn'), '#ff9900')
  assert.equal(typeColor('error'), '#f03f14')
  assert.equal(typeColor(), '#35495E')
})

test('prettyPrimary 为每个参数各打印一次，且只调用 console.log', () => {
  const calls = []
  const original = { log: console.log, table: console.table, dir: console.dir, group: console.group, groupEnd: console.groupEnd }
  console.log = (...args) => calls.push(args)
  try {
    prettyPrimary('欢迎使用', 'iot-platform')
  } finally {
    Object.assign(console, original)
  }
  assert.equal(calls.length, 1)
  // 第一个参数是 console 的样式模板，欢迎语与标题都在里面。
  assert.match(calls[0][0], /欢迎使用/)
  assert.match(calls[0][0], /iot-platform/)
})

test('对象参数走分组 + 表格，不落进普通 log', () => {
  const groups = []
  const original = { log: console.log, table: console.table, dir: console.dir, group: console.group, groupEnd: console.groupEnd }
  const tables = []
  console.group = (label) => groups.push(label)
  console.groupEnd = () => groups.push('/end')
  console.table = (value) => tables.push(value)
  console.log = () => {}
  try {
    pretty('success', '统计', [{ a: 1 }])
  } finally {
    Object.assign(console, original)
  }
  assert.deepEqual(groups, ['Console Group', '/end'])
  assert.deepEqual(tables, [[{ a: 1 }]])
})
