// @vitest-environment node
// `defineOptions` 的静态读取：它是页面形状（选壳 / 底栏 / 缓存）的正式来源，
// 读错一次就是「页面挂在错的壳里」或「缓存开关静默失效」，所以逐条钉住。
import { describe, expect, it, vi } from 'vitest'
import { readDefineOptions } from '../frontend/catalog/define-options.ts'
import { BUILTIN_META_FIELDS } from '../frontend/catalog/meta-fields.ts'

const sfc = (script: string) => `<script setup lang="ts">\n${script}\n</script>\n<template><div /></template>`

describe('defineOptions：只读页面形状相关的键', () => {
  it('读出 name / layout / mobileFooter / keepAlive', () => {
    expect(
      readDefineOptions(
        sfc("defineOptions({ name: 'MobileHome', layout: 'mobile', mobileFooter: true, keepAlive: false })"),
      ),
    ).toEqual({ name: 'MobileHome', layout: 'mobile', mobileFooter: 'true', keepAlive: 'false' })
  })

  it('不认识的键（inheritAttrs / props / emits）不进结果', () => {
    expect(
      readDefineOptions(sfc("defineOptions({ name: 'X', inheritAttrs: false, props: ['a'], layout: 'admin' })")),
    ).toEqual({ name: 'X', layout: 'admin' })
  })

  it('多行与尾逗号都能读（prettier 的默认格式）', () => {
    const source = sfc(`defineOptions({
  name: 'MobileMe',
  layout: 'mobile',
  mobileFooter: true,
})`)
    expect(readDefineOptions(source)).toEqual({ name: 'MobileMe', layout: 'mobile', mobileFooter: 'true' })
  })

  it('嵌套对象不会把字段截断：先按括号配对再切键', () => {
    // 旧实现用正则到第一个 `}`，`props: { a: 1 }` 会让后面的 layout 读丢。
    expect(
      readDefineOptions(sfc("defineOptions({ props: { a: 1 }, name: 'X', layout: 'fullscreen' })")),
    ).toEqual({ name: 'X', layout: 'fullscreen' })
  })

  it('值是表达式时按未声明处理：静态读不出来的东西不能猜', () => {
    expect(readDefineOptions(sfc("defineOptions({ name: 'X', layout: shellName })"))).toEqual({ name: 'X' })
  })

  it('没有 defineOptions 时返回空对象，不是一个 undefined 让调用方炸', () => {
    expect(readDefineOptions(sfc("const a = 1"))).toEqual({})
    expect(readDefineOptions('')).toEqual({})
  })

  it('`defineOptions` 只在注释里出现时不算（避免把文档示例当声明）', () => {
    expect(readDefineOptions(sfc("// defineOptions({ name: 'Wrong' })"))).toEqual({})
  })
})

describe('要读哪些键：由注册表的 componentOwned 标记决定，不是硬编码名单', () => {
  // 这几个用例锁的是「加字段只改一处」。名单若在 `define-options.ts` 里写死，
  // 采集期就读不到扩展声明的形状字段 —— 症状是「标了 componentOwned，但页面挂在错的壳里」。
  it('内置字段里标了 componentOwned 的那几个都在读', () => {
    const owned = Object.entries(BUILTIN_META_FIELDS)
      .filter(([, spec]) => spec.componentOwned === true)
      .map(([name]) => name)
    expect(owned.sort()).toEqual(['keepAlive', 'layout', 'mobileFooter', 'mobileScreen'])
  })

  it('扩展注册的 componentOwned 字段也能从 defineOptions 读到', async () => {
    // 注册表是进程级单例且没有撤销接口：另开一份模块图，把污染关在这条用例里。
    vi.resetModules()
    const meta = await import('../frontend/catalog/meta-fields.ts')
    const options = await import('../frontend/catalog/define-options.ts')
    meta.registerMetaField('sceneShellTest', { type: 'string', summary: '测试用形状字段', componentOwned: true })
    expect(options.readDefineOptions(sfc("defineOptions({ name: 'X', sceneShellTest: 'wide' })"))).toEqual({
      name: 'X',
      sceneShellTest: 'wide',
    })
    vi.resetModules()
  })

  it('没标 componentOwned 的自定义字段不进结果（describe 之类不是形状）', async () => {
    vi.resetModules()
    const meta = await import('../frontend/catalog/meta-fields.ts')
    const options = await import('../frontend/catalog/define-options.ts')
    meta.registerMetaField('noteTest', { type: 'string', summary: '测试用非形状字段' })
    expect(options.readDefineOptions(sfc("defineOptions({ name: 'X', noteTest: 'hello' })"))).toEqual({ name: 'X' })
    vi.resetModules()
  })
})
