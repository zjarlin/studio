import { describe, expect, test } from 'bun:test'
import {
  DEFAULT_QUERY,
  MAX_OFFSET,
  MAX_QUERY_LENGTH,
  PAGE_SIZE,
  STATUS_FILTERS,
  STATUS_VALUES,
  effectiveStatus,
  isListTab,
  isMemoryTab,
  isStatusFilter,
  mergeQuery,
  parseQuery,
  serializeQuery,
  statusLabel,
  statusTagType,
  type MemoryQueryState,
} from '../frontend/views/memory/query.ts'
import { formatBytes, formatTime, previewSourceText, previewText, publicPreview, sshStatusLabel } from '../frontend/views/memory/format.ts'
import { shareUrl } from '../frontend/views/memory/share.ts'

/**
 * URL 契约与展示格式化的纯函数测试。
 *
 * 这几条是**页面唯一真源**：`normalize()`、页签切换、分页与分享地址全靠它们。
 * 页面级 E2E 只能证明「这条链接现在长这样」，这里钉住的是**任意输入**下的形状 ——
 * 例如「重复键取第一项」「offset 按 24 对齐」「只清自己的键」。
 */

const SECRET = '[[secret:1c9cdfcab3e1f04ed45557f766e7fc1f]]'

describe('parseQuery', () => {
  test('空值回默认', () => {
    expect(parseQuery({})).toEqual(DEFAULT_QUERY)
    expect(parseQuery(new URLSearchParams(''))).toEqual(DEFAULT_QUERY)
  })

  test('合法值逐字段解析', () => {
    const state = parseQuery({
      tab: 'graph',
      space: 'sp',
      q: 'docker',
      status: 'pending',
      offset: '48',
      note: 'n1',
      node: 'n2',
    })
    expect(state).toEqual({ tab: 'graph', space: 'sp', q: 'docker', status: 'pending', offset: 48, note: 'n1', node: 'n2' })
  })

  test('重复键取第一项（复制链接再粘一次也不会炸）', () => {
    expect(parseQuery({ tab: ['wiki', 'notes'], q: ['a', 'b'] }).tab).toBe('wiki')
    expect(parseQuery({ q: ['a', 'b'] }).q).toBe('a')
  })

  test('非法页签 / 状态回落默认', () => {
    expect(parseQuery({ tab: '乱写', status: 'nope' }).tab).toBe('notes')
    expect(parseQuery({ tab: '乱写', status: 'nope' }).status).toBe('')
  })

  test('offset 只接受纯数字、按页对齐、夹在 0..MAX_OFFSET', () => {
    expect(parseQuery({ offset: '-5' }).offset).toBe(0)
    expect(parseQuery({ offset: 'abc' }).offset).toBe(0)
    expect(parseQuery({ offset: '7' }).offset).toBe(0)
    expect(parseQuery({ offset: '48' }).offset).toBe(48)
    expect(parseQuery({ offset: String(MAX_OFFSET + 1000) }).offset).toBe(MAX_OFFSET)
    expect(parseQuery({ offset: '1.5' }).offset).toBe(0)
  })

  test('文本字段去空白并按字符截断', () => {
    expect(parseQuery({ q: '  docker  ' }).q).toBe('docker')
    expect([...parseQuery({ q: '字'.repeat(MAX_QUERY_LENGTH + 10) }).q].length).toBe(MAX_QUERY_LENGTH)
    expect([...parseQuery({ space: 'x'.repeat(200) }).space].length).toBe(128)
  })

  test('非字符串（数组里的对象 / 数字）当没有', () => {
    expect(parseQuery({ tab: 42 as unknown as string }).tab).toBe('notes')
    expect(parseQuery({ note: { a: 1 } as unknown as string }).note).toBe('')
  })
})

describe('serializeQuery', () => {
  test('默认值与空值一律省略', () => {
    expect(serializeQuery(DEFAULT_QUERY)).toEqual({})
    expect(serializeQuery({ ...DEFAULT_QUERY, offset: 0, status: '' })).toEqual({})
  })

  test('键顺序固定，便于比较与快照', () => {
    const state: MemoryQueryState = {
      tab: 'pending', space: 'sp', q: 'q', status: 'failed', offset: 24, note: 'n1', node: 'n2',
    }
    expect(Object.keys(serializeQuery(state))).toEqual(['tab', 'space', 'q', 'status', 'offset', 'note', 'node'])
  })

  test('parse → serialize 是幂等的（规范形唯一）', () => {
    const raw = { tab: 'wiki', q: '  docker ', offset: '-3', status: 'nope', extra: 'keep-me' }
    const once = serializeQuery(parseQuery(raw))
    const twice = serializeQuery(parseQuery(once))
    expect(twice).toEqual(once)
    expect(once).toEqual({ tab: 'wiki', q: 'docker' })
  })
})

describe('mergeQuery', () => {
  test('保留别人的键，只覆盖自己的键', () => {
    const merged = mergeQuery({ from: 'menu', tab: 'graph', offset: '24' }, { tab: undefined, offset: undefined })
    expect(merged).toEqual({ from: 'menu' })
  })

  test('undefined / 空串表示删键，其余原样写入', () => {
    expect(mergeQuery({}, { q: '' })).toEqual({})
    expect(mergeQuery({}, { q: 'docker', status: 'pending' })).toEqual({ q: 'docker', status: 'pending' })
  })

  test('数组值按字符串数组保留（宿主自己的多值参数）', () => {
    expect(mergeQuery({ tag: ['a', 'b'] }, {})).toEqual({ tag: ['a', 'b'] })
  })
})

describe('页签与状态', () => {
  test('列表类页签才需要搜索 / 分页 / 轮询', () => {
    expect(['notes', 'sources', 'pending'].every((tab) => isListTab(tab as never))).toBe(true)
    expect(['wiki', 'graph', 'credentials', 'ssh'].some((tab) => isListTab(tab as never))).toBe(false)
  })

  test('待整理页把空状态解释成 unprocessed', () => {
    expect(effectiveStatus({ ...DEFAULT_QUERY, tab: 'pending' })).toBe('unprocessed')
    expect(effectiveStatus({ ...DEFAULT_QUERY, tab: 'notes' })).toBe('')
    expect(effectiveStatus({ ...DEFAULT_QUERY, tab: 'pending', status: 'failed' })).toBe('failed')
  })

  test('下拉不含 deleted / unprocessed，但手改 URL 仍认 unprocessed', () => {
    expect(STATUS_FILTERS).not.toContain('deleted' as never)
    // `unprocessed` 只在「待整理」页由 effectiveStatus 合成，不是用户可选项；
    // 放进下拉会出现两个「所有待整理」（本轮实测过）。
    expect(STATUS_FILTERS).not.toContain('unprocessed' as never)
    expect(STATUS_VALUES).toContain('unprocessed' as never)
    expect(parseQuery({ status: 'unprocessed' }).status).toBe('unprocessed')
    expect(parseQuery({ status: 'deleted' }).status).toBe('')
    expect(statusLabel('failed')).toBe('整理失败')
    expect(statusLabel('远端新增')).toBe('远端新增')
  })

  test('徽标色只回 Element Plus 的闭集', () => {
    expect(statusTagType('complete')).toBe('success')
    expect(statusTagType('failed')).toBe('danger')
    expect(statusTagType('unknown')).toBe('info')
  })

  test('类型守卫只认契约里的值', () => {
    expect(isMemoryTab('wiki')).toBe(true)
    expect(isMemoryTab('Wiki')).toBe(false)
    expect(isStatusFilter('pending')).toBe(true)
    expect(isStatusFilter('deleted')).toBe(false)
  })
})

describe('展示格式化', () => {
  test('列表预览折叠秘密引用与双向链接', () => {
    expect(publicPreview(`口令 password: ${SECRET}`)).toBe('口令 password: ［保密字段］')
    expect(publicPreview('关联 [[一号泵]] 与 [[巡检手册|巡检]]')).toBe('关联 一号泵 与 巡检手册')
    expect(previewSourceText(`部署 ${SECRET}`, 100)).not.toContain('[[secret:')
  })

  test('预览按字符截断（emoji 不被切成半个）', () => {
    expect(previewText('👨‍👩‍👧abc', 2)).toBe('👨‍👩‍👧a…')
    expect(previewText('abc', 10)).toBe('abc')
  })

  test('时间戳按本地时区、空值给 -', () => {
    expect(formatTime(undefined)).toBe('-')
    expect(formatTime(null)).toBe('-')
    expect(formatTime(Number.NaN)).toBe('-')
    expect(formatTime(new Date(2026, 11, 5, 8, 4).getTime())).toBe('2026-12-05 08:04')
  })

  test('字节数与 SSH 状态展示', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1024)).toBe('1.0 KB')
    expect(formatBytes(1024 * 1024 * 2)).toBe('2.0 MB')
    expect(sshStatusLabel('verified')).toBe('免密通过')
    expect(sshStatusLabel('whatever')).toBe('whatever')
  })
})

describe('shareUrl', () => {
  test('根相对 apiBase 去尾斜杠后拼接', () => {
    expect(shareUrl('/admin-api', '/memory/share/abc')).toBe('/admin-api/memory/share/abc')
    expect(shareUrl('/admin-api/', '/memory/share/abc')).toBe('/admin-api/memory/share/abc')
  })

  test('绝对 apiBase 原样使用', () => {
    expect(shareUrl('https://example.com/api/', '/memory/share/abc')).toBe('https://example.com/api/memory/share/abc')
  })

  test('空 apiBase 只回站内路径', () => {
    expect(shareUrl('  ', '/memory/share/abc')).toBe('/memory/share/abc')
  })

  test('拒绝协议相对与缺前导斜杠的 path', () => {
    expect(() => shareUrl('/admin-api', '//evil.example/x')).toThrow('分享链接无效')
    expect(() => shareUrl('/admin-api', 'memory/share/abc')).toThrow('分享链接无效')
  })

  test('分页尺寸与契约常量一致', () => {
    expect(PAGE_SIZE).toBe(24)
    expect(parseQuery({ offset: '24' }).offset).toBe(PAGE_SIZE)
  })
})
