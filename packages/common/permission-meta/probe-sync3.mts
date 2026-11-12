// 只读：用最新库快照重跑同步模拟
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

type Decl = any
type Row = { id: number; name: string; type: number; status: number; path: string; comp: string; pid: number | null; perm: string }
type State = { id: string; menuId: number; active: boolean; defaults: Record<string,string>; overrides: Record<string,string>; applied: Record<string,string> }

const cat = JSON.parse(readFileSync('/tmp/new-catalog-now.json','utf8')) as { menus: Decl[] }
const rows = JSON.parse(readFileSync('/tmp/db-menus3.json','utf8')) as Row[]
const meta = JSON.parse(readFileSync('/tmp/db-meta3.json','utf8')) as State[]
const APP = 'water-treatment-admin'
const existing = new Map(rows.map(r => [r.id, r]))
const valuesOf = (r: Row): Record<string,string> => ({
  componentName:'', name:r.name, component:r.comp ?? '', path:r.path ?? '', parentId:String(r.pid ?? 0),
  icon:'', sort:'0', type:String(r.type), visible:'true', status:String(r.status), keepAlive:'true', alwaysShow:'true', permission:r.perm ?? '',
})
const valuesOfDecl = (d: Decl, parentId: number): Record<string,string> => ({
  componentName:d.componentName ?? '', name:d.name, component:d.component ?? '', path:d.path ?? '', parentId:String(parentId),
  icon:d.icon ?? '', sort:String(d.sort ?? 0), type:String(d.type), visible:String(d.visible ?? true),
  status:String(d.status ?? 1), keepAlive:String(d.keepAlive ?? true), alwaysShow:String(d.alwaysShow ?? true), permission:d.permission ?? '',
})
const stableMenuId = (identity: string) => {
  const hex = createHash('sha256').update(identity,'utf8').digest('hex').slice(0,12)
  return -(parseInt(hex,16) + 1)
}
const normComp = (c: string) => (c ?? '').split('?')[0].replace(/\.vue$/,'').replace(/^\/+/,'').replace(/^views\//,'')
const matchesLegacy = (d: Decl, r: Row) =>
  d.type === 1
    ? r.type === 1 && r.path.replace(/^\/+|\/+$/g,'') === d.path.replace(/^\/+|\/+$/g,'') && (r.pid === null || r.pid === 0)
    : d.type === 2
      ? r.type === 2 && normComp(r.comp) === d.component
      : r.type === 3 && r.name === d.name && (r.perm ?? '') === (d.permission ?? '')
const captureOverrides = (prev: Record<string,string>, applied: Record<string,string>, current: Record<string,string>) => {
  const out = { ...prev }
  for (const [k,v] of Object.entries(current)) if (applied[k] !== v) out[k] = v
  return out
}

const byId = new Map(meta.map(s => [s.id, s]))
const byMenuId = new Map(meta.map(s => [s.menuId, s]))
const problems: string[] = []
const identities = new Map<string, number>()
for (const d of cat.menus) {
  const identity = `${APP}:${d.metaId}`
  const st = byId.get(identity)
  const legacy = [...existing.values()].filter(r => matchesLegacy(d, r))
  if (st === undefined && legacy.length > 1) problems.push(`legacy 多命中 ${d.metaId} -> ${legacy.map(r=>r.id)}`)
  const menuId = st?.menuId ?? legacy[0]?.id ?? stableMenuId(identity)
  if (st === undefined && !byMenuId.has(menuId) && legacy.length === 0 && existing.has(menuId)) problems.push(`ID 冲突 ${d.metaId}`)
  identities.set(d.metaId, menuId)
}
const dups = new Map<number,string[]>()
for (const [m,id] of identities) dups.set(id, [...(dups.get(id) ?? []), m])
for (const [id,l] of dups) if (l.length>1) problems.push(`同一菜单多声明 ${id}: ${l.join(', ')}`)

const effective = new Map<number, Record<string,string>>()
const defaultsBy = new Map<string, Record<string,string>>()
let changed = 0, inserted = 0
for (const d of [...cat.menus].sort((a,b)=>a.type-b.type)) {
  const identity = `${APP}:${d.metaId}`
  const menuId = identities.get(d.metaId)!
  const parentId = d.parentMetaId === null ? 0 : identities.get(d.parentMetaId)!
  const defaults = valuesOfDecl(d, parentId)
  defaultsBy.set(d.metaId, defaults)
  const st = byId.get(identity) ?? byMenuId.get(menuId)
  const cur = existing.has(menuId) ? valuesOf(existing.get(menuId)!) : undefined
  let ov: Record<string,string>
  if (st && cur) ov = captureOverrides(st.overrides, st.applied, cur)
  else if (st) ov = { ...st.overrides, status:'0', visible:'false' }
  else if (cur) { ov = {}; for (const [k,v] of Object.entries(cur)) if (defaults[k] !== v) ov[k]=v }
  else { ov = {}; inserted++ }
  const eff = { ...defaults, ...ov, component: d.component, componentName: d.componentName ?? '' }
  effective.set(menuId, eff)
  const same = st && st.active && st.id === identity && st.applied && JSON.stringify(st.applied) === JSON.stringify(eff) && JSON.stringify(st.defaults) === JSON.stringify(defaults)
  if (!same) changed++
}
const present = new Set(cat.menus.map(d=>`${APP}:${d.metaId}`))
const removed = meta.filter(s=>!present.has(s.id) && s.active)
const removedIds = new Set(removed.map(s=>s.menuId))
const vanished: number[] = [], kept: number[] = []
for (const s of removed) {
  const cur = existing.has(s.menuId) ? valuesOf(existing.get(s.menuId)!) : s.applied
  const child = cur.type === '1' && [...existing.values()].some(r => (r.pid ?? 0) === s.menuId && !removedIds.has(r.id) && r.status === 1)
  if (child) kept.push(s.menuId); else vanished.push(s.menuId)
}
console.log('problems', problems.length); problems.forEach(p=>console.log('  !',p))
console.log('would write (changed/inserted)', changed, '| rows to insert', inserted)
console.log('deactivate', vanished.length, '| kept because children', kept.length, kept.slice(0,5))
console.log('sample vanished:', vanished.slice(0,5).map(id=>existing.get(id)?.name ?? '?'))
