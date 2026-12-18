import { test, expect } from 'bun:test'
import { aboutText, frontendAbout, sameBuild } from '../frontend/plugins/settings/about.ts'

test('前端构建期注入的版本信息有合法兜底', () => {
  expect(frontendAbout.version).toBeTruthy()
})

test('aboutText 拼接版本与构建标识', () => {
  expect(aboutText({ version: '0.1.0', commit: 'abc1234', buildTime: '2026-12-17T14:00:00' }))
    .toBe('0.1.0 · abc1234 · 2026-12-17T14:00:00')
  expect(aboutText({ version: '0.1.0', commit: '', buildTime: '' })).toBe('0.1.0')
  expect(aboutText(null)).toBe('读取中…')
})

test('sameBuild 只比较版本与 commit，容忍构建时间差', () => {
  const a = { version: '0.1.0', commit: 'abc1234', buildTime: '2026-12-17T14:00:00' }
  expect(sameBuild(a, { ...a, buildTime: '2026-12-17T14:00:01' })).toBe(true)
  expect(sameBuild(a, { ...a, commit: 'def5678' })).toBe(false)
  expect(sameBuild(a, { ...a, version: '0.2.0' })).toBe(false)
  expect(sameBuild(null, a)).toBe(true)
  expect(sameBuild(a, null)).toBe(true)
})
