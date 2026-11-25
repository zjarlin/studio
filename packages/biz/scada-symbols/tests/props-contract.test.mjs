import test from 'node:test'
import assert from 'node:assert/strict'
import { propsOfSfc, sourceComponentProps } from '../frontend/graphics/symbol-source-package/props-contract.mjs'

// 契约面板的字段表来自作者写的 SFC，不是第二份声明：这里锁定「读得出什么、读不出什么」。
// 判据是字段的 name/type/required/default 四元组，不是「反正返回了数组」。
const sfc = (script) => `<script setup lang="ts">\n${script}\n</script>\n<template><div /></template>`

const fieldsOf = (script) => propsOfSfc(sfc(script), 'Main.vue')

test('defineProps 类型字面量：标量给类型，可选与默认值决定必填', () => {
  const fields = fieldsOf(`defineProps<{ title: string; count?: number; visible: boolean }>()`)
  assert.deepEqual(fields, [
    { name: 'title', type: 'string', required: true },
    { name: 'count', type: 'number', required: false },
    { name: 'visible', type: 'boolean', required: true }
  ])
})

test('withDefaults 把字面量默认值带出来，并因此不再必填', () => {
  const fields = fieldsOf(`
defineProps<{ title?: string; count?: number; ratio?: number; enabled?: boolean; note?: string | null }>()
`)
  assert.deepEqual(fields.map((field) => field.name), ['title', 'count', 'ratio', 'enabled', 'note'])
  const withDefaults = fieldsOf(`
withDefaults(defineProps<{ title?: string; count?: number; ratio?: number; enabled?: boolean }>(), {
  title: '欢迎回来',
  count: 42,
  ratio: -0.5,
  enabled: false
})`)
  assert.deepEqual(withDefaults, [
    { name: 'title', type: 'string', required: false, default: '欢迎回来' },
    { name: 'count', type: 'number', required: false, default: 42 },
    { name: 'ratio', type: 'number', required: false, default: -0.5 },
    { name: 'enabled', type: 'boolean', required: false, default: false }
  ])
})

test('接口与类型别名两种写法同样解析', () => {
  const viaInterface = fieldsOf(`
interface Props { label: string }
const props = withDefaults(defineProps<Props>(), { label: '示例水厂' })
`)
  assert.deepEqual(viaInterface, [{ name: 'label', type: 'string', required: false, default: '示例水厂' }])
  const viaAlias = fieldsOf(`
type Props = { value: number }
defineProps<Props>()
`)
  assert.deepEqual(viaAlias, [{ name: 'value', type: 'number', required: true }])
})

test('对象/数组/联合等复杂类型记作 unknown，面板只给 JSON 兜底', () => {
  const fields = fieldsOf(`
defineProps<{
  address: { offset: number }
  tags: string[]
  hint?: string
  mode: 'a' | 'b'
}>()
`)
  assert.deepEqual(fields, [
    { name: 'address', type: 'unknown', required: true },
    { name: 'tags', type: 'unknown', required: true },
    { name: 'hint', type: 'string', required: false },
    { name: 'mode', type: 'unknown', required: true }
  ])
})

test('数组式 defineProps 没有类型契约，返回空表而不是猜', () => {
  assert.deepEqual(fieldsOf(`defineProps(['title', 'count'])`), [])
  assert.deepEqual(fieldsOf(`const props = defineProps({ title: String })`), [])
})

test('入口文件优先取 sourcePackage.entry，其次才是单文件 vueSource', () => {
  const html = {
    sourcePackage: {
      version: 1,
      entry: 'App.vue',
      files: [
        { path: 'Main.vue', content: sfc(`defineProps<{ wrong: string }>()`) },
        { path: 'App.vue', content: sfc(`defineProps<{ right: string }>()`) }
      ]
    }
  }
  assert.deepEqual(sourceComponentProps(html), [{ name: 'right', type: 'string', required: true }])
  assert.deepEqual(sourceComponentProps({ vueSource: sfc(`defineProps<{ single: number }>()`) }), [
    { name: 'single', type: 'number', required: true }
  ])
  // 入口缺失、无 html 定义都按「没有契约」处理，调用方回退 JSON。
  assert.deepEqual(sourceComponentProps({ sourcePackage: { entry: 'Nope.vue', files: [] } }), [])
  assert.deepEqual(sourceComponentProps(undefined), [])
  assert.deepEqual(sourceComponentProps({ source: '12' }), [])
})

test('语法错误不抛异常，返回空表（保存路径不能被契约解析挡住）', () => {
  assert.deepEqual(propsOfSfc(sfc('defineProps<{ title: '), 'Main.vue'), [])
  assert.deepEqual(propsOfSfc('', 'Main.vue'), [])
  assert.deepEqual(propsOfSfc(null, 'Main.vue'), [])
})
