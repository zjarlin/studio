/**
 * 文本排版：换行、溢出裁剪/省略号与运行期字号自适应。
 *
 * 这里是纯函数，宽度测量由调用方注入（浏览器传 canvas 测量，测试传确定性估算），
 * 因此同一份规则在设计态、运行态和单元测试里完全一致，不依赖 DOM。
 */

let canvasContext
/** 浏览器里优先用真实字体度量，测量失败或不在浏览器时退回确定性估算。 */
function canvasMeasure(text, fontSize) {
  if (typeof document === 'undefined') {
    return estimateTextWidth(text, fontSize)
  }
  if (canvasContext === undefined) {
    canvasContext = document.createElement('canvas').getContext('2d') ?? null
  }
  if (!canvasContext) {
    return estimateTextWidth(text, fontSize)
  }
  canvasContext.font = `${fontSize}px sans-serif`
  return canvasContext.measureText(String(text)).width
}

/** 不注入测量器时的确定性估算：CJK 按一个字宽，其余按 0.55 个字宽。 */
export function estimateTextWidth(text, fontSize) {
  let ratio = 0
  for (const char of String(text)) {
    if (char === '\t') {
      ratio += 2
    } else if (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uffef]/.test(char)) {
      ratio += 1
    } else if (/\s/.test(char)) {
      ratio += 0.3
    } else {
      ratio += 0.55
    }
  }
  return ratio * fontSize
}

export const TEXT_OVERFLOWS = ['show', 'hide', 'ellipsis']
export const TEXT_WRAPS = ['none', 'normal', 'break']
export const ELLIPSIS = '…'
const LINE_HEIGHT_RATIO = 1.2

const lineHeight = (fontSize) => fontSize * LINE_HEIGHT_RATIO

// 按空白断词的贪心换行；'normal' 不在词内断开，词本身超宽才按字符硬切，'break' 允许任意字符处断开。
function wrapParagraph(paragraph, fontSize, maxWidth, wrap, measure) {
  if (wrap === 'none' || paragraph === '') {
    return [paragraph]
  }
  const lines = []
  let line = ''
  let word = ''
  const commit = (value) => lines.push(value.replace(/\s+$/, ''))
  const flushWord = () => {
    if (word === '') {
      return
    }
    if (line !== '' && measure(line + word, fontSize) > maxWidth) {
      commit(line)
      line = ''
    }
    if (measure(line + word, fontSize) <= maxWidth) {
      line += word
      word = ''
      return
    }
    let chunk = ''
    for (const char of word) {
      if (chunk !== '' && measure(chunk + char, fontSize) > maxWidth) {
        commit(chunk)
        chunk = ''
      }
      chunk += char
    }
    line = chunk
    word = ''
  }
  for (const char of paragraph) {
    if (/\s/.test(char)) {
      flushWord()
      if (line !== '' && measure(line + ' ', fontSize) <= maxWidth) {
        line += ' '
      }
      continue
    }
    word += char
    if (wrap === 'break') {
      flushWord()
    }
  }
  flushWord()
  commit(line)
  return lines
}

function wrapText(text, fontSize, maxWidth, wrap, measure) {
  if (wrap === 'none') {
    return String(text).split('\n')
  }
  return String(text)
    .split('\n')
    .flatMap((paragraph) => wrapParagraph(paragraph, fontSize, maxWidth, wrap, measure))
}

// 裁剪策略要真正把内容去掉：这里按字符硬切到框宽，不依赖渲染器二次裁剪。
function hardClip(line, fontSize, maxWidth, measure) {
  if (measure(line, fontSize) <= maxWidth) {
    return line
  }
  const chars = [...line]
  let end = chars.length
  while (end > 0 && measure(chars.slice(0, end).join(''), fontSize) > maxWidth) {
    end -= 1
  }
  return chars.slice(0, end).join('')
}

// force 用于高度截断：此时即使本行宽度够，也要留出省略号提示后面还有内容。
function ellipsize(line, fontSize, maxWidth, measure, force = false) {
  if (!force && measure(line, fontSize) <= maxWidth) {
    return line
  }
  if (measure(ELLIPSIS, fontSize) > maxWidth) {
    return ''
  }
  const chars = [...line]
  let end = chars.length
  while (end > 0 && measure(chars.slice(0, end).join('') + ELLIPSIS, fontSize) > maxWidth) {
    end -= 1
  }
  return chars.slice(0, end).join('') + ELLIPSIS
}

// 溢出策略：show 保留全部换行结果（视觉溢出交给渲染器），hide 丢掉放不下的行，
// ellipsis 在最后一行补省略号提示后面还有内容。
function clampLines(lines, fontSize, maxLines, overflow, maxWidth, measure) {
  const heightOverflow = lines.length > maxLines
  const widthOverflow = lines.some((line) => measure(line, fontSize) > maxWidth)
  if (overflow === 'show') {
    return { lines, truncated: heightOverflow || widthOverflow }
  }
  const limited = lines.slice(0, maxLines)
  const last = limited.length - 1
  if (overflow === 'ellipsis') {
    return {
      lines: limited.map((line, index) =>
        ellipsize(line, fontSize, maxWidth, measure, index === last && heightOverflow)
      ),
      truncated: heightOverflow || widthOverflow
    }
  }
  return {
    lines: limited.map((line) => hardClip(line, fontSize, maxWidth, measure)),
    truncated: heightOverflow || widthOverflow
  }
}

/** 给定字号下的排版结果：行、是否被高度截断、整体是否溢出。 */
function layout(text, fontSize, maxWidth, maxHeight, overflow, wrap, measure) {
  const lines = wrapText(text, fontSize, maxWidth, wrap, measure)
  const maxLines = Math.max(1, Math.floor(maxHeight / lineHeight(fontSize)))
  const fitted = clampLines(lines, fontSize, maxLines, overflow, maxWidth, measure)
  return { lines: fitted.lines, truncated: fitted.truncated, overflows: fitted.truncated }
}

/**
 * 运行期文本适配：按图元框换行，超出时按 overflow 裁剪或加省略号；
 * autoFit 打开时在 [minFontSize, fontSize] 内二分找到能放下全部文字的字号。
 * 返回最终文本（含换行符）、字号与是否被截断，调用方据此渲染，不改设计文档。
 */
export function fitShapeText(text, options = {}) {
  const content = text == null ? '' : String(text)
  const measure = options.measure ?? canvasMeasure
  const width = Number.isFinite(options.width) ? Math.max(1, options.width) : 160
  const height = Number.isFinite(options.height) ? Math.max(1, options.height) : 80
  const fontSize = Number.isFinite(options.fontSize) && options.fontSize > 0 ? options.fontSize : 24
  const minFontSize = Number.isFinite(options.minFontSize) && options.minFontSize > 0
    ? Math.min(options.minFontSize, fontSize)
    : Math.min(8, fontSize)
  const overflow = TEXT_OVERFLOWS.includes(options.overflow) ? options.overflow : 'show'
  const wrap = TEXT_WRAPS.includes(options.wrap) ? options.wrap : 'normal'
  const autoFit = options.autoFit === true

  let size = fontSize
  let result = layout(content, size, width, height, overflow, wrap, measure)
  if (autoFit && result.overflows && minFontSize < size) {
    let low = minFontSize
    let high = size
    let best = layout(content, minFontSize, width, height, overflow, wrap, measure)
    let bestSize = minFontSize
    while (high - low > 0.5) {
      const middle = (low + high) / 2
      const candidate = layout(content, middle, width, height, overflow, wrap, measure)
      if (candidate.overflows) {
        high = middle
      } else {
        best = candidate
        bestSize = middle
        low = middle
      }
    }
    size = bestSize
    result = best
  }
  return {
    text: result.lines.join('\n'),
    fontSize: size,
    overflow,
    wrap,
    lineCount: result.lines.length,
    truncated: result.truncated
  }
}

/** 渲染器需要把溢出的行真正裁掉时使用；文本本身仍是完整内容。 */
export function visibleLineCount(height, fontSize) {
  return Math.max(1, Math.floor(height / lineHeight(fontSize)))
}
