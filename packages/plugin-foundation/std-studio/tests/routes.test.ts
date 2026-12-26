import { test, expect } from 'bun:test'
import { PluginRoutes, pluginMethodStatus, scopedPrincipal } from '../backend/service/routes.ts'

test('单项授权只匹配所属制品的精确请求，不更改共享登录身份',()=>{
  const route = {owner:'std-plugin-a',handler:()=>new Response(),actions:[{code:'ack',name:'确认',requests:['POST /alarms/ack']}]}
  const viewer = {tenant:'default',user:'worker',role:'viewer' as const}
  const grants = ['std-plugin-a:ack','std-plugin-a:removed']
  const apply = (request:string)=>scopedPrincipal(viewer,route,grants,request)
  expect(apply('GET /alarms')).toEqual({...viewer,actions:['ack']})
  expect(apply('POST /alarms/ack').role).toBe('operator')
  for (const key of ['DELETE /alarms/ack','POST /alarms/ack/','POST /alarms/acknowledge']) {
    expect(apply(key).role).toBe('viewer')
  }
  expect(scopedPrincipal(viewer,{...route,owner:'std-plugin-b'},grants,'POST /alarms/ack')).toBe(viewer)
  expect(scopedPrincipal(viewer,{...route,actions:[]},grants,'POST /alarms/ack')).toBe(viewer)
  expect(viewer.role).toBe('viewer')
})

test('exact routes and most specific subtrees survive independent disposal', () => {
  const routes = new PluginRoutes()
  const outer = () => new Response('outer')
  const inner = () => new Response('inner')
  const exact = () => new Response('exact')
  routes.register('/demo/*',outer)
  const remove = routes.register('/demo/items/*',inner)
  routes.register('/demo/items/list',exact)
  expect(routes.resolve('/demo/items/list')).toBe(exact)
  expect(routes.resolve('/demo/items/45')).toBe(inner)
  expect(routes.resolve('/demo2/items')).toBeUndefined()
  expect(routes.resolve('/demo/items2')).toBe(outer)
  expect(()=>routes.register('/*',outer)).toThrow()
  expect(()=>routes.register('/demo/*',inner)).toThrow()
  remove()
  expect(routes.resolve('/demo/items/45')).toBe(outer)
  expect(routes.resolve('/demo/items/list')).toBe(exact)
})

test('only plugin endpoints allow additional methods, all writes require a matching origin', () => {
  const origin = 'https://example.com'
  for (const method of ['PUT','PATCH','DELETE','HEAD']) {
    expect(pluginMethodStatus(method,'/api/market',origin,origin)).toBe(405)
    expect(pluginMethodStatus(method,'/api/plugins/demo',origin,origin)).toBeUndefined()
  }
  expect(pluginMethodStatus('PUT','/api/agent/settings',origin,origin)).toBeUndefined()
  expect(pluginMethodStatus('PUT','/api/agent/page-prompt',origin,origin)).toBeUndefined()
  expect(pluginMethodStatus('PATCH','/api/agent/settings',origin,origin)).toBe(405)
  expect(pluginMethodStatus('PATCH','/api/agent/page-prompt',origin,origin)).toBe(405)
  expect(pluginMethodStatus('PUT','/api/settings',origin,origin)).toBeUndefined()
  expect(pluginMethodStatus('PATCH','/api/settings',origin,origin)).toBe(405)
  for (const method of ['POST','PUT','PATCH','DELETE']) {
    expect(pluginMethodStatus(method,'/api/plugins/demo',null,origin)).toBe(403)
    expect(pluginMethodStatus(method,'/api/plugins/demo','https://other.example',origin)).toBe(403)
  }
})


test('反向代理显式允许的 HTTPS 来源可通过，其他来源仍拒绝', () => {
  const direct = 'http://127.0.0.1:3000'
  const proxied = 'https://studio.example.com'
  expect(pluginMethodStatus('POST', '/api/plugins/demo', proxied, [direct, proxied])).toBeUndefined()
  expect(pluginMethodStatus('POST', '/api/plugins/demo', 'https://evil.example', [direct, proxied])).toBe(403)
  expect(pluginMethodStatus('POST', '/api/plugins/demo', null, [direct, proxied])).toBe(403)
})

test('插件路由携带审计来源但不顺带扩大未声明细粒度授权的范围', () => {
  const routes = new PluginRoutes()
  routes.register('/sample/*', () => new Response(), undefined, undefined, 'std-plugin-sample')
  const match = routes.match('/sample/items/42')
  expect(match).toMatchObject({ path: '/sample/*', source: 'std-plugin-sample' })
  expect(match?.owner).toBeUndefined()
})
