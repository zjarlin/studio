export const identity = [1, 0, 0, 1, 0, 0]
export const point = (p, m) => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] })
export function multiply(a, b) {
  return [a[0]*b[0]+a[2]*b[1], a[1]*b[0]+a[3]*b[1], a[0]*b[2]+a[2]*b[3], a[1]*b[2]+a[3]*b[3], a[0]*b[4]+a[2]*b[5]+a[4], a[1]*b[4]+a[3]*b[5]+a[5]]
}
export function blockMatrix(entity, block, column, row) {
  const angle = (entity.rotation ?? 0) * Math.PI / 180
  const c = Math.cos(angle), s = Math.sin(angle)
  const x = entity.xScale ?? 1, y = entity.yScale ?? 1
  const base = block.position ?? { x: 0, y: 0 }
  const translation = [1, 0, 0, 1, entity.position.x, entity.position.y]
  const rotation = [c, s, -s, c, 0, 0]
  const offset = [x, 0, 0, y, column * (entity.columnSpacing ?? 0) - base.x*x, row * (entity.rowSpacing ?? 0) - base.y*y]
  return multiply(multiply(translation, rotation), offset)
}
function arc(center, radius, start, sweep) {
  const count = Math.max(2, Math.ceil(Math.abs(sweep) / (Math.PI / 32)))
  return Array.from({ length: count + 1 }, (_, i) => ({ x: center.x + radius * Math.cos(start + sweep * i / count), y: center.y + radius * Math.sin(start + sweep * i / count) }))
}
function bulge(a, b) {
  if (!a.bulge) { return [a, b] }
  const dx = b.x-a.x, dy = b.y-a.y
  const chord = Math.hypot(dx, dy)
  if (!chord) { return [a, b] }
  const offset = chord * (1-a.bulge*a.bulge) / (4*a.bulge)
  const center = { x: (a.x+b.x)/2-dy/chord*offset, y: (a.y+b.y)/2+dx/chord*offset }
  return arc(center, Math.hypot(a.x-center.x,a.y-center.y), Math.atan2(a.y-center.y,a.x-center.x), 4*Math.atan(a.bulge))
}
export function entityPoints(entity) {
  if (entity.type === 'LINE') { return entity.vertices }
  if (entity.type === 'CIRCLE' || entity.type === 'ARC') {
    const start = entity.type === 'CIRCLE' ? 0 : entity.startAngle
    let sweep = entity.type === 'CIRCLE' ? Math.PI*2 : entity.endAngle-start
    if (sweep <= 0) { sweep += Math.PI*2 }
    return arc(entity.center, entity.radius, start, sweep)
  }
  if (entity.type === 'POLYLINE' || entity.type === 'LWPOLYLINE') {
    const vertices = entity.vertices ?? []
    const result = []
    const count = entity.shape ? vertices.length : vertices.length-1
    for (let i = 0; i < count; i++) {
      result.push(...bulge(vertices[i], vertices[(i+1)%vertices.length]).slice(0,-1))
    }
    if (vertices.length) { result.push(entity.shape ? vertices[0] : vertices.at(-1)) }
    return result
  }
  return null
}
export function bounds(points) {
  const result = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) { throw new Error('CAD 坐标不是有限数值') }
    result.minX = Math.min(result.minX,p.x)
    result.minY = Math.min(result.minY,p.y)
    result.maxX = Math.max(result.maxX,p.x)
    result.maxY = Math.max(result.maxY,p.y)
  }
  return result
}
