export const KINDS = ['box', 'sphere', 'cylinder', 'cone', 'torus', 'pipe', 'tank', 'pump']
export const MAX_OBJECTS = 200
export const MAX_DOCUMENT_BYTES = 1024 * 1024

const vector = { type: 'array', items: { type: 'number', minimum: -1000, maximum: 1000 }, minItems: 3, maxItems: 3 }
const properties = {
  id: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_-]{0,63}$' },
  label: { type: 'string', maxLength: 100 },
  kind: { type: 'string', enum: KINDS },
  position: vector,
  rotation: vector,
  size: { type: 'array', items: { type: 'number', minimum: 0.01, maximum: 100 }, minItems: 3, maxItems: 3 },
  color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
  points: { type: 'array', items: vector, maxItems: 64 },
  tag: { type: 'string', maxLength: 120 }
}

export const SCENE_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['version', 'name', 'objects'],
  properties: {
    version: { type: 'integer', enum: [1] },
    name: { type: 'string', minLength: 1, maxLength: 100 },
    objects: {
      type: 'array', maxItems: MAX_OBJECTS,
      items: { type: 'object', additionalProperties: false, required: Object.keys(properties), properties }
    }
  }
}

export const GENERATION_INSTRUCTIONS = `你是工业三维场景建模助手。根据用户文字生成完整场景 JSON，只输出符合 Schema 的数据。禁止输出代码、URL、外部资源或 shell 指令。
坐标单位为米，Y 轴向上；position 是对象中心的世界坐标；rotation 是 XYZ 欧拉角，单位为度。所有对象位于地面以上，布局避免重叠。对象 id 唯一且稳定。
size 是宽、高、深，均为正数。box 为长方体；sphere 为椭球；cylinder/cone 为沿 Y 轴的柱体/锥体；torus 为水平环形；tank 是自带支脚、顶盖的立式储罐；pump 是沿 X 轴布置的卧式离心泵。
pipe 的 points 是相对 position 的折线坐标，至少两个点，相邻点不得重合，size[0] 为管道直径，另外两个尺寸填 1。其他形状 points 必须为空数组。管道连接设备时根据中心与尺寸计算接口位置。
color 使用六位十六进制颜色。label 用用户语言命名；tag 仅保存用户明确给出的位号，否则为空字符串，不虚构实时数据。
只生成用户要求的设备和适量底座、护栏等几何细节。保持物体比例合理、颜色区分清楚。若提供 currentScene，在其基础上执行用户修改并返回完整结果，保留无关对象。`

export class SceneError extends Error {
  constructor(code, detail = '') {
    super(detail ? `${code}: ${detail}` : code)
    this.code = code
    this.detail = detail
  }
}

function requireValue(condition, code, detail) {
  if (!condition) {
    throw new SceneError(code, detail)
  }
}

const finite = (n, low, high) => typeof n === 'number' && Number.isFinite(n) && n >= low && n <= high
const vec = (value, low, high) => Array.isArray(value) && value.length === 3 && value.every((n) => finite(n, low, high))
const text = (value, max) => typeof value === 'string' && value.length <= max && !/[\u0000-\u001f]/.test(value)
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

export function validateScene(value) {
  requireValue(record(value) && value.version === 1, 'document')
  requireValue(Object.keys(value).every((key) => ['version', 'name', 'objects'].includes(key)), 'fields')
  requireValue(text(value.name, 100) && value.name.trim().length > 0, 'name')
  requireValue(Array.isArray(value.objects) && value.objects.length <= MAX_OBJECTS, 'limit')
  const ids = new Set()
  const objects = value.objects.map((node) => {
    requireValue(record(node), 'object')
    requireValue(Object.keys(node).length === Object.keys(properties).length && Object.keys(node).every((key) => key in properties), 'fields', node.id)
    requireValue(typeof node.id === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(node.id) && !ids.has(node.id), 'id', node.id)
    requireValue(KINDS.includes(node.kind), 'kind', node.id)
    requireValue(vec(node.position, -1000, 1000) && vec(node.rotation, -1000, 1000) && vec(node.size, 0.01, 100), 'geometry', node.id)
    requireValue(text(node.label, 100) && text(node.tag, 120), 'label', node.id)
    requireValue(typeof node.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(node.color), 'color', node.id)
    requireValue(Array.isArray(node.points) && node.points.length <= 64 && node.points.every((point) => vec(point, -1000, 1000)), 'points', node.id)
    if (node.kind === 'pipe') {
      requireValue(node.points.length >= 2, 'points', node.id)
      requireValue(node.points.slice(1).every((point, index) => Math.hypot(...point.map((v, axis) => v - node.points[index][axis])) >= 0.001), 'points', node.id)
    } else {
      requireValue(node.points.length === 0, 'points', node.id)
    }
    ids.add(node.id)
    return { ...node, position: [...node.position], rotation: [...node.rotation], size: [...node.size], points: node.points.map((point) => [...point]) }
  })
  return { version: 1, name: value.name.trim(), objects }
}

export function parseScene(source) {
  requireValue(typeof source === 'string' && new TextEncoder().encode(source).length <= MAX_DOCUMENT_BYTES, 'limit')
  let value
  try {
    value = JSON.parse(source)
  } catch {
    throw new SceneError('json')
  }
  return validateScene(value)
}

export function emptyScene() {
  return { version: 1, name: 'Scene', objects: [] }
}

export function exampleScene() {
  const node = (id, kind, position, size, color, extra = {}) => ({ id, kind, position, size, color, label: id, rotation: [0, 0, 0], points: [], tag: '', ...extra })
  return validateScene({ version: 1, name: 'Pump station', objects: [
    node('base', 'box', [0, -0.15, 0], [12, 0.3, 8], '#334155'),
    node('tank-a', 'tank', [-3, 2.5, 0], [2.4, 5, 2.4], '#0891b2', { tag: 'T-101' }),
    node('tank-b', 'tank', [3, 2.5, 0], [2.4, 5, 2.4], '#0d9488', { tag: 'T-102' }),
    node('pump', 'pump', [0, 0.7, 2.5], [2, 1.4, 1], '#f59e0b', { tag: 'P-101' }),
    node('feed', 'pipe', [0, 0, 0], [0.18, 1, 1], '#38bdf8', { points: [[-3, 0.75, 1], [-3, 0.75, 2.5], [-1, 0.75, 2.5]] }),
    node('outlet', 'pipe', [0, 0, 0], [0.18, 1, 1], '#34d399', { points: [[1, 0.75, 2.5], [3, 0.75, 2.5], [3, 0.75, 1]] })
  ] })
}
