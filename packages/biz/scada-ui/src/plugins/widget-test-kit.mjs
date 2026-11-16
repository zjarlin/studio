// 模板图元测试工具：把「路径包围盒 / 文字估算 / 布局回归」这类判定收成一份，
// 避免每个图元族各抄一套（抄出来的第二份迟早会和第一份对不上）。
// 只给 *.test.mjs 用，不参与生产打包。

/**
 * 线段角度：以 (x1,y1) 为原点、正上方为 0°，顺时针为正。
 * 指针/摆杆的 d 恒为 `M x1 y1 L x2 y2`，取后两个数字即可。
 */
export const lineAngle = (part) => {
  const numbers = String(part.d).match(/-?\d*\.?\d+/g).map(Number)
  const dx = numbers[2] - numbers[0]
  const dy = numbers[3] - numbers[1]
  return (Math.atan2(dx, -dy) * 180) / Math.PI
}

/**
 * 弧段采样：SVG 的 `A` 只给端点与两个标志位，圆心要按规范反解。
 * 只取端点会把整圆量成一个点（`M cx-r cy A … cx+r cy A …` 的两端同高），
 * 所以沿弧按 1° 采样取点；半径几十像素时误差 < 0.01px，足够做布局断言。
 */
const arcSamples = (x1, y1, rx, ry, rotation, largeArc, sweep, x2, y2) => {
  if (rx === 0 || ry === 0) return [[x2, y2]]
  const phi = (rotation * Math.PI) / 180
  const cos = Math.cos(phi)
  const sin = Math.sin(phi)
  const dx = (x1 - x2) / 2
  const dy = (y1 - y2) / 2
  const x1p = cos * dx + sin * dy
  const y1p = -sin * dx + cos * dy
  const scale = Math.sqrt((x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry))
  const ax = scale > 1 ? rx * scale : rx
  const ay = scale > 1 ? ry * scale : ry
  const numerator = ax * ax * ay * ay - ax * ax * y1p * y1p - ay * ay * x1p * x1p
  const denominator = ax * ax * y1p * y1p + ay * ay * x1p * x1p
  const factor = (largeArc === sweep ? -1 : 1) * Math.sqrt(Math.max(0, numerator / denominator))
  const cxp = (factor * ax * y1p) / ay
  const cyp = (-factor * ay * x1p) / ax
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2
  const angleOf = (ux, uy) => Math.atan2(uy, ux)
  const start = angleOf((x1p - cxp) / ax, (y1p - cyp) / ay)
  const end = angleOf((x1p - cxp) / ax, (y1p - cyp) / ay)
  const target = angleOf((-x1p - cxp) / ax, (-y1p - cyp) / ay)
  let delta = target - start
  if (sweep === 1 && delta < 0) delta += Math.PI * 2
  if (sweep === 0 && delta > 0) delta -= Math.PI * 2
  const steps = Math.max(8, Math.ceil((Math.abs(delta) * 180) / Math.PI))
  return Array.from({ length: steps + 1 }, (_, index) => {
    const angle = start + (delta * index) / steps
    return [cx + cos * ax * Math.cos(angle) - sin * ay * Math.sin(angle), cy + sin * ax * Math.cos(angle) + cos * ay * Math.sin(angle)]
  })
}

/**
 * SVG 路径包围盒：parts 里的 rect / circle 已被规范化成 path.d，
 * 所以按绘图命令逐段取点即可。`A` 的 large-arc / sweep 标志位是 0/1，不能当坐标。
 */
export const pathBox = (d) => {
  const tokens = String(d).match(/[MLHVACSQZmlhvacsqz]|-?\d*\.?\d+/g) ?? []
  let x = 0
  let y = 0
  let command = ''
  const xs = []
  const ys = []
  const record = () => {
    xs.push(x)
    ys.push(y)
  }
  let i = 0
  const next = () => Number(tokens[i++])
  while (i < tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[i])) command = tokens[i++]
    switch (command.toUpperCase()) {
      case 'M':
      case 'L':
      case 'T':
        x = next(); y = next(); record()
        break
      case 'H':
        x = next(); record()
        break
      case 'V':
        y = next(); record()
        break
      case 'A': {
        const rx = next(); const ry = next(); const rotation = next()
        const largeArc = next(); const sweep = next()
        const endX = next(); const endY = next()
        for (const [px, py] of arcSamples(x, y, rx, ry, rotation, largeArc, sweep, endX, endY)) {
          xs.push(px); ys.push(py)
        }
        x = endX; y = endY
        break
      }
      case 'C':
        next(); next(); next(); next(); x = next(); y = next(); record()
        break
      case 'S':
      case 'Q':
        next(); next(); x = next(); y = next(); record()
        break
      case 'Z':
        break
      default:
        i++
    }
  }
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
}

/** 几何部件的包围盒；文字部件没有 d，返回 undefined，用 textBox 单独判。 */
export const boxOf = (part) => (part.d === undefined ? undefined : pathBox(part.d))

/** 包围盒中心与尺寸，便于断言「把手落点」「高亮块对齐」。 */
export const centerOf = (part) => {
  const box = boxOf(part)
  return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2, width: box.maxX - box.minX, height: box.maxY - box.minY }
}

// 文字宽度按「全角 1em、半角 0.56em」估算，足以发现挤压与越界这类布局回归。
export const estimateWidth = (content, size) =>
  [...String(content)].reduce((sum, char) => sum + (/[\u2e80-\u9fff\uff00-\uffef]/.test(char) ? 1 : 0.56) * size, 0)

/**
 * 标签压盖检查：文字与「小实心图形」（灯珠、触点、圆点、把手）相交时，
 * 只有文字中心落在该图形内部才算「序号/页码内嵌」，否则就是标签被切掉一截。
 * 默认文字布局只比文字与文字，这条补的是「文字压在图形边缘」这一类。
 */
export const assertTextClearOfShapes = (assert, symbol, parts, maxSize = 40) => {
  const shapes = parts
    .filter(part => part.d !== undefined)
    .map(part => ({ box: pathBox(part.d), part }))
    // 小图形才判：卡片底、大圆盘这类背景让文字压在上面是正常的。
    .filter(({ box, part }) => (box.maxX - box.minX) <= maxSize && (box.maxY - box.minY) <= maxSize)
    // 细线（刻度线、连接线）不算图形：文字本来就该跨在它们上面。
    .filter(({ part }) => !(part.fill === 'none' && (part.strokeWidth ?? 0) < 2))
  for (const text of textBoxes(parts)) {
    const centerX = text.x
    const centerY = (text.top + text.bottom) / 2
    for (const { box } of shapes) {
      const overlapX = text.left < box.maxX && box.minX < text.right
      const overlapY = text.top < box.maxY && box.minY < text.bottom
      if (!overlapX || !overlapY) continue
      const embedded = centerX > box.minX && centerX < box.maxX && centerY > box.minY && centerY < box.maxY
      assert.ok(embedded, `${symbol.id} 文字「${text.text}」压住图形（${JSON.stringify(box)}）`)
    }
  }
}

/** 文字包围盒：模板统一 text-anchor="middle"，所以 x 是文字中心、y 是基线。 */
export const textBox = (part) => {
  const size = part.fontSize ?? 12
  const width = estimateWidth(part.text, size)
  return {
    x: part.x,
    y: part.y,
    left: part.x - width / 2,
    right: part.x + width / 2,
    top: part.y - size,
    bottom: part.y + size * 0.2,
    size,
    text: part.text
  }
}

export const textBoxes = (parts) => parts.filter(part => part.text !== undefined).map(textBox)

/**
 * 布局回归：文字不出图元、不互相压。
 * 两个文字「算重叠」的条件是纵向基线间距小于半个字高、横向包围盒相交。
 */
export const assertTextLayout = (assert, symbol, parts) => {
  for (const box of textBoxes(parts)) {
    assert.ok(box.left >= 4 && box.right <= symbol.width - 4, `${symbol.id} 文字越界：${box.text}`)
    assert.ok(box.top >= 2 && box.bottom <= symbol.height - 1, `${symbol.id} 文字越界：${box.text}`)
  }
  const texts = textBoxes(parts)
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      const vertical = Math.abs(texts[i].y - texts[j].y) < ((texts[i].size + texts[j].size) / 2) * 0.92
      const horizontal = texts[i].left < texts[j].right - 1 && texts[j].left < texts[i].right - 1
      assert.equal(vertical && horizontal, false, `${symbol.id} 文字重叠：${texts[i].text} / ${texts[j].text}`)
    }
  }
}

// 合法颜色只有三种形态：十六进制、rgb()/rgba()、以及 none/transparent。
// 参数名写进 paint() 时若少了引号之外的裸标识符约定，求值会把 `textColor`
// 这样的字符串原样留在 fill/stroke 上——浏览器当成非法值整条描边丢掉，图上少一笔却没人报错。
const LEGAL_PAINT = /^(?:#[0-9a-fA-F]{3,8}|rgba?\([^)]*\)|none|transparent)$/

/**
 * 颜色回归：每个 fill / stroke 都必须是已解析的真实颜色。
 * `where` 只用于给失败信息补充上下文（例如当前使用的是哪套参数）。
 */
export const assertPaintResolved = (assert, symbol, parts, where = '') => {
  for (const part of parts) {
    for (const key of ['fill', 'stroke']) {
      const value = part[key]
      if (value === undefined) continue
      assert.match(
        String(value),
        LEGAL_PAINT,
        `${symbol.id}${where ? `（${where}）` : ''} 的 ${key} 不是合法颜色：${JSON.stringify(value)}（参数名漏进了颜色表达式？）`
      )
    }
  }
}
