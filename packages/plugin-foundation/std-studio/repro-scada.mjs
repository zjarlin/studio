import { Context } from '@deepseek-ai/cordis'
import { createPluginEntry } from './backend/entry/index.ts'

const version = process.argv[2] ?? '0.2.170'
const manifest = JSON.parse(await Bun.file(`/tmp/s${version === '0.2.170' ? '170' : '168'}/manifest.json`).text())

const root = new Context()
const db = { query: async () => [], transaction: async (fn) => fn({ query: async () => [] }), transfer: async () => {} }
const routes = { register() { return () => {} } }
const hostLog = { registerSource() { return () => {} }, record() {} }
for (const [name, value] of [['std:db', db], ['std:http', { register() {} }], ['std:operation-log', hostLog]]) {
  root.plugin({ name, apply(ctx) { ctx.provide(name, value) } })
}

const source = await Bun.file(`/tmp/s${version === '0.2.170' ? '170' : '168'}/backend/index.mjs`).text()
const entry = createPluginEntry(root, {
  id: manifest.id,
  scope: manifest.scopedOperator === true ? ctx => {
    let scoped = ctx.isolate('std:http')
    scoped.provide('std:http', { register: (path, handler) => routes.register(path, handler) })
    scoped = scoped.isolate('std:operation-log')
    scoped.provide('std:operation-log', { registerSource: () => hostLog.registerSource(), record: () => hostLog.record() })
    return scoped
  } : undefined,
  load: async () => (await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)).default,
  onChange: e => console.log('change', e.phase, e.error ? String(e.error).slice(0, 300) : ''),
})

const phase = await entry.whenReady()
console.log('phase', phase, 'error', entry.error ? String(entry.error).slice(0, 500) : null)
const outer = entry.outerFiber
console.log('outer', outer?.state, 'inner', entry.innerFiber?.state)
if (entry.innerFiber) {
  console.log('inner inject', JSON.stringify(entry.innerFiber.inject))
}
await entry.dispose()
process.exit(0)