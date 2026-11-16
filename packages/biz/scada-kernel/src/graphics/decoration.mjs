// 图元装饰：背景块、边框、阴影与整体透明度。
// 与「属性变化」「几何动画」都不同——它不读读数，只描述选中图元在画面上的外框，
// 因此任意图元（工业图元、模板图元、基本形状）共用同一份协议，画布与 SVG 导出共用同一份求值。

export const DECORATION_COLOR = /^(none|#[0-9a-fA-F]{6})$/

export const DECORATION_LIMITS = {
  opacity: [0.2, 1],
  radius: [0, 64],
  padding: [0, 32],
  borderWidth: [0, 16],
  dash: [0, 32],
  blur: [0, 64],
  offset: [-64, 64],
  alpha: [0, 1]
}

const finite = (value, min, max) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max

const num = (value, key, fallback) => {
  if (value === undefined) return fallback
  const [min, max] = DECORATION_LIMITS[key]
  if (!finite(value, min, max)) throw new Error('装饰数值超出范围：' + key)
  return value
}

function color(value, key, allowNone) {
  if (value === undefined) return undefined
  if (
    typeof value !== 'string' ||
    !DECORATION_COLOR.test(value) ||
    (!allowNone && value === 'none')
  ) {
    throw new Error('装饰颜色只支持 ' + (allowNone ? 'none 或 ' : '') + '六位十六进制：' + key)
  }
  return value
}

const FIELDS = {
  root: ['enabled', 'opacity', 'color', 'background', 'border', 'shadow'],
  background: ['color', 'radius', 'padding'],
  border: ['color', 'width', 'radius', 'dash'],
  shadow: ['color', 'blur', 'x', 'y', 'alpha']
}

/** 未知字段直接报错而不是静默丢弃：保存后画布不按它渲染，只丢字段会变成「写了却没生效」。 */
function rejectUnknown(value, kind, label) {
  const unknown = Object.keys(value).filter((key) => !FIELDS[kind].includes(key))
  if (unknown.length) throw new Error('装饰' + label + '包含未支持字段：' + unknown.join('、'))
}

function section(value, key, label) {
  if (value == null) return undefined
  if (typeof value !== 'object' || Array.isArray(value))
    throw new Error('装饰' + label + '应为对象')
  rejectUnknown(value, key, label)
  return value
}

/**
 * 归一化装饰配置：
 * - `enabled: false` 表示「装饰可见性」关闭，画布只画图元本体；颜色和整体透明度仍应用于本体；
 * - 三段（background / border / shadow）按存在与否启用，未配置则不画；
 * - 只返回已知字段，未知字段直接拒绝，避免把导入数据透传给渲染器。
 */
export function normalizeDecoration(value) {
  if (value == null) return undefined
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('装饰配置应为对象')
  rejectUnknown(value, 'root', '')
  const background = section(value.background, 'background', '背景')
  const border = section(value.border, 'border', '边框')
  const shadow = section(value.shadow, 'shadow', '阴影')
  const result = {
    ...(value.enabled === undefined ? {} : { enabled: Boolean(value.enabled) }),
    ...(value.opacity === undefined ? {} : { opacity: num(value.opacity, 'opacity', 1) }),
    ...(value.color === undefined ? {} : { color: color(value.color, 'color', false) })
  }
  if (background) {
    result.background = {
      color: color(background.color, 'background.color', true) ?? 'none',
      radius: num(background.radius, 'radius', 8),
      padding: num(background.padding, 'padding', 6)
    }
  }
  if (border) {
    result.border = {
      color: color(border.color, 'border.color', false) ?? '#38bdf8',
      width: num(border.width, 'borderWidth', 1),
      radius: num(border.radius, 'radius', 8),
      dash: num(border.dash, 'dash', 0)
    }
  }
  if (shadow) {
    result.shadow = {
      color: color(shadow.color, 'shadow.color', false) ?? '#000000',
      blur: num(shadow.blur, 'blur', 12),
      x: num(shadow.x, 'offset', 0),
      y: num(shadow.y, 'offset', 4),
      alpha: num(shadow.alpha, 'alpha', 0.35)
    }
  }
  return Object.keys(result).length ? result : undefined
}

/**
 * 把装饰求值成一块贴在图元下方的矩形（画布与 SVG 共用）：
 * 返回 null 表示没有可见装饰，调用方只处理 `opacity`。
 */
export function decorationBox(decoration, width, height) {
  const normalized = normalizeDecoration(decoration)
  if (!normalized || normalized.enabled === false) {
    return { opacity: normalized?.opacity ?? 1, rect: null }
  }
  const background = normalized.background
  const border = normalized.border
  const shadow = normalized.shadow
  const padding = Math.max(background?.padding ?? 0, border?.width ?? 0)
  const rect =
    background || border || shadow
      ? {
          x: -padding,
          y: -padding,
          width: width + padding * 2,
          height: height + padding * 2,
          fill: background && background.color !== 'none' ? background.color : undefined,
          stroke: border && border.width > 0 ? border.color : undefined,
          strokeWidth: border?.width ?? 0,
          cornerRadius: Math.max(background?.radius ?? 0, border?.radius ?? 0),
          ...(border && border.dash > 0 ? { dashPattern: [border.dash, border.dash] } : {}),
          // Leafer 的阴影没有独立 alpha 字段：透明度直接折进颜色，导出与画布才能一致。
          ...(shadow
            ? {
                shadow: {
                  color: shadow.color + alphaHex(shadow.alpha),
                  blur: shadow.blur,
                  x: shadow.x,
                  y: shadow.y,
                  box: true
                }
              }
            : {})
        }
      : null
  return { opacity: normalized.opacity ?? 1, rect }
}

/** 装饰矩形 → SVG 片段（导出与画布同一几何）。颜色已按白名单校验过，无需再转义。 */
export function decorationSvg(decoration, width, height) {
  const { opacity, rect } = decorationBox(decoration, width, height)
  if (!rect) return { opacity, markup: '' }
  const shadow = rect.shadow
    ? ` filter="drop-shadow(${rect.shadow.x}px ${rect.shadow.y}px ${rect.shadow.blur}px ${rect.shadow.color})"`
    : ''
  const radius = rect.cornerRadius ? ` rx="${rect.cornerRadius}"` : ''
  const dash = rect.dashPattern ? ` stroke-dasharray="${rect.dashPattern.join(' ')}"` : ''
  const markup =
    `<rect data-scada-decoration="1" x="${rect.x}" y="${rect.y}" width="${rect.width}" height="${rect.height}"` +
    ` fill="${rect.fill ?? 'none'}" stroke="${rect.stroke ?? 'none'}" stroke-width="${rect.strokeWidth}"${radius}${dash}${shadow}/>`
  return { opacity, markup }
}

function alphaHex(alpha) {
  const value = Math.round(Math.min(1, Math.max(0, alpha)) * 255)
  return value.toString(16).padStart(2, '0').toUpperCase()
}

/** 颜色装饰只覆盖强调色；保留状态、主题底色及图元作者的固定配色。 */
export function decoratePalette(palette, decoration) {
  const color = decoration?.color
  return color ? { ...palette, accent: color, accentDim: color + '40' } : palette
}

/** 基本形状保留原填充，移除颜色能力即可恢复。 */
export function decoratedFill(shape) {
  return shape.decoration?.color ?? shape.fill
}
