import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ELLIPSIS,
  TEXT_OVERFLOWS,
  TEXT_WRAPS,
  estimateTextWidth,
  fitShapeText,
  visibleLineCount
} from './text-fit.mjs'

// 测试用确定性测量器：每字符 0.5 倍字号宽，避免依赖宿主字体度量，结果可复现。
const measure = (text, fontSize) => [...String(text)].length * fontSize * 0.5

test('文本排版按图元框换行并在超出时裁剪或加省略号', () => {
  const long = '液位高高报警'
  // 刚好放下：不裁剪也不缩小。
  const fits = fitShapeText(long, { width: 60, height: 40, fontSize: 20, measure })
  assert.equal(fits.truncated, false)
  assert.equal(fits.text, long)
  // 不裁剪：完整文字保留（含换行），只标记溢出，由画布按 textOverflow=show 原样显示。
  const shown = fitShapeText(long, { width: 50, height: 40, fontSize: 20, measure })
  assert.equal(shown.overflow, 'show')
  assert.equal(shown.text.replace('\n', ''), long)
  assert.equal(shown.truncated, true)
  // 裁剪：丢掉放不下的行，保留的行本身不再超宽。
  const hidden = fitShapeText(long, {
    width: 50,
    height: 40,
    fontSize: 20,
    measure,
    overflow: 'hide'
  })
  assert.equal(hidden.text, '液位高高报')
  assert.equal(hidden.truncated, true)
  assert.ok(hidden.text.split('\n').every((line) => measure(line, 20) <= 50))
  // 不换行时裁剪也必须真正切到框宽，不能把超宽整行原样交给渲染器。
  const clipped = fitShapeText('supercalifragilistic', {
    width: 50,
    height: 200,
    fontSize: 20,
    measure,
    wrap: 'none',
    overflow: 'hide'
  })
  assert.ok(measure(clipped.text, 20) <= 50)
  // 省略号：最后一行用省略号收尾，且总宽度不超过框宽。
  const ellipsis = fitShapeText(long, {
    width: 50,
    height: 40,
    fontSize: 20,
    measure,
    overflow: 'ellipsis'
  })
  assert.ok(ellipsis.text.endsWith(ELLIPSIS))
  assert.ok(measure(ellipsis.text, 20) <= 50)
})

test('高度不足时省略号出现在最后一行，未被裁剪的文本不改写', () => {
  const lines = fitShapeText('line1\nline2\nline3', {
    width: 200,
    height: 40,
    fontSize: 20,
    measure,
    overflow: 'ellipsis'
  })
  assert.equal(lines.lineCount, 1)
  assert.equal(lines.text, 'line1' + ELLIPSIS)
  assert.equal(lines.truncated, true)
  const fits = fitShapeText('line1\nline2\nline3', {
    width: 200,
    height: 200,
    fontSize: 20,
    measure,
    overflow: 'ellipsis'
  })
  assert.equal(fits.text, 'line1\nline2\nline3')
  assert.equal(fits.truncated, false)
})

test('换行策略区分不换行、按词换行与任意字符换行', () => {
  const text = 'Liquid level alarm'
  const none = fitShapeText(text, { width: 100, height: 200, fontSize: 20, measure, wrap: 'none' })
  assert.deepEqual(none.text.split('\n'), [text])
  const normal = fitShapeText(text, {
    width: 100,
    height: 200,
    fontSize: 20,
    measure,
    wrap: 'normal'
  })
  assert.deepEqual(normal.text.split('\n'), ['Liquid', 'level', 'alarm'])
  // 单词本身超过框宽时仍要硬切，否则会永久溢出；两种策略都必须保证每行不超宽。
  for (const wrap of ['normal', 'break']) {
    const wide = fitShapeText('supercalifragilistic', {
      width: 50,
      height: 200,
      fontSize: 20,
      measure,
      wrap
    })
    assert.ok(wide.text.split('\n').every((line) => measure(line, 20) <= 50))
  }
})

test('自动缩放字号直到放下全部文字，且不小于配置下限', () => {
  const text = '液位高高报警'
  const fitted = fitShapeText(text, {
    width: 50,
    height: 40,
    fontSize: 20,
    minFontSize: 8,
    measure,
    autoFit: true
  })
  assert.equal(fitted.truncated, false)
  assert.ok(fitted.fontSize < 20 && fitted.fontSize >= 8)
  assert.equal(fitted.text.replace('\n', ''), text)
  // 文字短到任意字号都放不下时，缩到下限并按溢出策略裁剪，不会无限缩。
  const floored = fitShapeText(text, {
    width: 10,
    height: 10,
    fontSize: 20,
    minFontSize: 8,
    measure,
    autoFit: true,
    overflow: 'ellipsis'
  })
  assert.equal(floored.fontSize, 8)
  assert.equal(floored.truncated, true)
  // 关闭自动缩放时保持设计字号，不做任何隐式缩小。
  const fixed = fitShapeText(text, { width: 50, height: 40, fontSize: 20, measure })
  assert.equal(fixed.fontSize, 20)
})

test('排版入参非法时退回安全默认值，不抛异常也不产生负尺寸', () => {
  const fallback = fitShapeText('温度', {
    width: Number.NaN,
    height: -5,
    fontSize: Number.NaN,
    overflow: 'html',
    wrap: 'script'
  })
  assert.equal(fallback.overflow, 'show')
  assert.equal(fallback.wrap, 'normal')
  assert.ok(fallback.fontSize > 0)
  assert.ok(fallback.lineCount >= 1)
  assert.equal(fitShapeText(null).text, '')
  assert.equal(visibleLineCount(40, 20), 1)
  assert.equal(visibleLineCount(0, 20), 1)
})

test('默认估算器对 CJK 与拉丁字符给出确定性宽度', () => {
  assert.equal(estimateTextWidth('温度', 20), 40)
  assert.ok(estimateTextWidth('abc', 20) < estimateTextWidth('温度', 20))
  assert.deepEqual(TEXT_OVERFLOWS, ['show', 'hide', 'ellipsis'])
  assert.deepEqual(TEXT_WRAPS, ['none', 'normal', 'break'])
})


test('多行不换行文本逐行省略，极窄框不越界绘制省略号', () => {
  const result = fitShapeText('abcdefghij\nklmnopqrst', {
    width: 50, height: 100, fontSize: 20, measure, wrap: 'none', overflow: 'ellipsis'
  })
  assert.deepEqual(result.text.split('\n'), ['abcd…', 'klmn…'])
  const narrow = fitShapeText('alarm', {
    width: 1, height: 100, fontSize: 20, measure, wrap: 'none', overflow: 'ellipsis'
  })
  assert.equal(narrow.text, '')
  assert.equal(narrow.truncated, true)
})

test('非正字号安全回退，自动缩放输出字号与最终排版度量一致', () => {
  for (const invalid of [0, -20]) {
    const result = fitShapeText('temperature', {
      fontSize: invalid, minFontSize: invalid, width: 10, height: 10, autoFit: true, measure
    })
    assert.ok(result.fontSize > 0)
  }
  const result = fitShapeText('abcdefghijkl', {
    width: 51, height: 100, fontSize: 20, minFontSize: 8, autoFit: true,
    wrap: 'none', overflow: 'hide', measure
  })
  assert.equal(result.truncated, false)
  assert.ok(measure(result.text, result.fontSize) <= 51)
})
