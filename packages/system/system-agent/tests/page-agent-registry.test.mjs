// 页面助手注册表与顶栏槽位的接缝测试。
//
// 这两个接缝是「把 page-agent 从 common 搬进 system」时唯一真正的行为改动：
// 注册表从「壳组件的 provide 作用域」改成「唯一容器里的单值端口」。搬错的表现是
// **顶层页面注册的工具在面板里看不见**，而类型检查、构建、门禁全绿 —— 所以这里钉住形状。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Context } from '@deepseek-ai/cordis'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const pkgRoot = join(here, '..')
const read = (rel) => readFileSync(join(pkgRoot, rel), 'utf8')

const registry = await import('../frontend/components/page-agent/registry.ts')
const { createPageAgentRegistry, createPageAgentService, PAGE_AGENT_REGISTRY, injectPageAgent } = registry

test('注册表 token 用 Symbol.for：同一包被两个 program 各加载一次也落到同一个键', () => {
  // 用 Symbol() 的话，宿主与预览各自加载一份模块会得到两个 token，
  // 绑进容器的那份和页面读的那份不是同一个，工具静默丢失。
  assert.equal(typeof PAGE_AGENT_REGISTRY, 'symbol')
  assert.equal(PAGE_AGENT_REGISTRY, Symbol.for('zjarlin.page-agent.registry'))
})

test('没有容器、没有 scope provider 时 injectPageAgent 返回空注册表而不是抛错', () => {
  // 只装了包、没装布局插件的宿主：面板要能打开、能聊天，只是没有页面工具。
  // 抛错会变成挂载期白屏 —— 比「少几个工具」糟得多。
  const value = injectPageAgent()
  assert.equal(typeof value.revision, 'object')
  assert.ok('value' in value.revision, 'revision 必须是 ref，面板靠它重算工具')
  assert.equal(typeof value.registry.register, 'function')
  assert.equal(value.registry.current(), undefined, '空注册表没有当前条目')
})

test('createPageAgentRegistry 每次产出独立实例，revision 随注册递增', () => {
  const a = createPageAgentRegistry()
  const b = createPageAgentRegistry()
  assert.notEqual(a.registry, b.registry)
  assert.equal(a.revision.value, 0)

  const off = a.registry.register({ id: () => 'x', prompt: () => '', getContext: () => ({}), tools: [] })
  assert.equal(a.revision.value, 1)
  assert.ok(a.registry.current())

  off()
  assert.equal(a.revision.value, 2, '注销也要递增：面板据此重算')
  assert.equal(a.registry.current(), undefined)
  assert.equal(b.revision.value, 0, '另一个实例不受影响')
})

test('页面助手服务把注册表.register 暴露为 Cordis 服务 std:page-agent', () => {
  const value = createPageAgentRegistry()
  const service = createPageAgentService(value)
  const off = service.register({ id: () => 'p', prompt: () => '提示', getContext: () => ({}), tools: [] })
  assert.equal(value.registry.current().prompt(), '提示')
  off()
  assert.equal(value.registry.current(), undefined)
})

test('Cordis 跨插件提供 std:page-agent，页面注册随 Fiber 卸载回收', async () => {
  const value = createPageAgentRegistry()
  const service = createPageAgentService(value)
  const root = new Context()
  await root.plugin({
    name: 'host-page-agent',
    apply(ctx) { ctx.provide('std:page-agent', service) },
  })
  let toolPage
  const pluginFiber = await root.plugin({
    name: 'binary-plugin',
    inject: ['std:page-agent'],
    apply(ctx) {
      ctx.effect(() => ctx.get('std:page-agent').register({
        id: () => 'notice',
        prompt: () => '公告管理提示词',
        getContext: () => ({ page: 'notice' }),
        tools: [{
          name: 'read_notice', description: '读取公告',
          parameters: { type: 'object', properties: {} },
          execute: () => ({ ok: true }),
        }],
      }))
      toolPage = ctx.get('std:page-agent')
    },
  })
  assert.equal(toolPage, service)
  assert.equal(value.registry.current().prompt(), '公告管理提示词')
  await pluginFiber.dispose()
  assert.equal(value.registry.current(), undefined, '插件卸载后注册的工具必须消失')
  await root.fiber.dispose()
})

test('布局插件把注册表绑进容器、把顶栏入口贡献成 LayoutHeaderAgentContribution', () => {
  // 壳与包的契约只有这两条。读源码断言是有意的：真正跑起来要整棵 Vue + Vite 树，
  // 而这里要守的是「用的是哪个 token、走的是哪条注册方式」，源码就是唯一证据。
  const src = read('frontend/layout/page-agent-contribution.ts')

  assert.match(src, /ctx\.di\.bindInstance\(\s*PAGE_AGENT_REGISTRY/, '注册表必须 bindInstance 进唯一容器')
  assert.match(src, /ctx\.di\.contribute\(\s*LayoutHeaderAgentContribution/, '顶栏入口必须走 contribute')
  assert.match(src, /ctx\.provide\(\s*'std:page-agent'/, '页面助手必须通过 Cordis 服务暴露给插件')
  assert.doesNotMatch(src, /@Single\(/, '市场条目不能用 @Single：它不随 Fiber 回收，卸载后留死图标')
  assert.match(src, /inject\s*:\s*\[\s*'di'\s*\]/, '读 ctx.di 必须在静态 inject 里声明')
  assert.match(src, /extends LayoutHeaderAgentContribution/, '贡献必须是顶栏助手槽位的子类')
})

test('包清单导出 layout-plugin 子入口：宿主只按这个约定发现插件', () => {
  // @zjarlin/permission-meta/layout-plugins 只扫宿主直接依赖里导出 './layout-plugin' 的包。
  // 少了这条导出 = 插件静默不装载（顶栏没有助手，且没有任何报错）。
  const pkg = JSON.parse(read('package.json'))
  assert.equal(pkg.exports['./layout-plugin'], './frontend/layout/page-agent-contribution.ts')
  assert.equal(pkg.exports['./components/page-agent'], './frontend/components/page-agent/index.ts')
})

test('包不再依赖已退役的 @zjarlin/page-agent', () => {
  const pkg = JSON.parse(read('package.json'))
  const all = { ...pkg.dependencies, ...pkg.peerDependencies, ...pkg.devDependencies }
  assert.equal(all['@zjarlin/page-agent'], undefined, '浅别名对应的包已并入本包，不该再声明')
  for (const dep of ['vue', 'element-plus', 'deep-chat', '@zjarlin/layout']) {
    assert.ok(all[dep], `${dep} 必须是 peer：宿主与页面共用同一份实例`)
  }
})

test('壳不反向依赖本包：common 里不许出现 system-agent 的 import', () => {
  // 这是「为什么要有 LayoutHeaderAgentContribution」的全部理由。
  // 只看 import / from，不看注释：壳里可以（也应该）用注释说明「这个槽由 system-agent 填」。
  const shellHeader = read('../../common/infra-ui/layout/frontend/shell/ShellHeader.vue')
  const imports = [...shellHeader.matchAll(/(?:^|\n)\s*import[\s\S]*?from\s+['"]([^'"]+)['"]/g)].map((m) => m[1])
  const offenders = imports.filter((spec) => /system-agent|(^|\/)page-agent|ChatDotRound/.test(spec))
  assert.deepEqual(offenders, [], '壳 import 了 AI 能力：common → system 反向依赖又回来了')
  assert.ok(
    imports.some((spec) => spec.includes('element-plus/icons-vue')),
    '壳仍然引图标库（它自己的主题/全屏/设置要用），只是不该为助手引 ChatDotRound'
  )
  const layoutPkg = JSON.parse(read('../../common/infra-ui/layout/package.json'))
  const peers = { ...layoutPkg.dependencies, ...layoutPkg.peerDependencies }
  assert.equal(peers['@zjarlin/system-agent-ui'], undefined, 'layout 不该把 system-agent 声明成依赖')
  assert.equal(peers['@zjarlin/page-agent'], undefined, 'layout 不该再依赖已退役的 page-agent')
})

test('包内模块不从公开门面取内部符号：index.ts 不导出注册表，取它会 MISSING_EXPORT', () => {
  // 真实踩过：布局插件原本写 `import { createPageAgentRegistry, PAGE_AGENT_REGISTRY, PageAgent }
  // from '../components/page-agent/index.ts'`。index.ts 是**给宿主的门面**，有意不导出前两者，
  // 于是 `vite build` 报 [MISSING_EXPORT] 而 `vue-tsc` 全绿 —— 门面里 `export *` 的组合
  // 让 tsc 认为符号存在。所以这里静态核一遍：门面导出的名字必须是 registry 的子集，
  // 且包内兄弟模块不得从门面取未导出的符号。
  const facade = read('frontend/components/page-agent/index.ts')
  const exported = new Set(
    [...facade.matchAll(/export\s+(?:\{([^}]+)\}|type\s*\{([^}]+)\})/g)]
      .flatMap((m) => (m[1] ?? m[2] ?? '').split(','))
      .map((name) => name.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop())
      .filter(Boolean)
  )
  for (const internal of ['createPageAgentRegistry', 'PAGE_AGENT_REGISTRY', 'injectPageAgent']) {
    assert.ok(!exported.has(internal), `${internal} 不该出现在公开门面里：它是包内实现`)
  }
  assert.ok(exported.has('PageAgent'), '门面必须导出 PageAgent')
  assert.ok(exported.has('usePageAgent'), '门面必须导出 usePageAgent')
  assert.ok(exported.has('providePageAgent'), '门面必须导出 providePageAgent（夹具/探针用）')

  // 兄弟模块（布局插件）只能从 registry.ts 取内部符号。
  const plugin = read('frontend/layout/page-agent-contribution.ts')
  const facadeImports = [...plugin.matchAll(/import\s*\{([^}]+)\}\s*from\s*'\.\.\/components\/page-agent\/index\.ts'/g)]
    .flatMap((m) => m[1].split(',').map((n) => n.trim()))
    .filter(Boolean)
  const offenders = facadeImports.filter((name) => !exported.has(name))
  assert.deepEqual(
    offenders,
    [],
    `布局插件从门面取了未导出的符号：${offenders.join(', ')} —— 运行时是 [MISSING_EXPORT]`
  )
  assert.match(
    plugin,
    /from '\.\.\/components\/page-agent\/registry\.ts'/,
    '内部符号必须从 registry.ts 取'
  )
})
