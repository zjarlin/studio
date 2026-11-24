import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { InversifyBridge, CompiletimePlugin, resolveCompiletimePluginOrder } from '@zjarlin/cordis-ext/frontend'
// **静态 import 是本测试的前提**：`@Single` 在模块求值时把 provider 写进全局登记表，
// 而 `new InversifyBridge()` 只读构造那一刻的表。宿主的顺序也是这样 ——
// `virtual:cordis-plugins` 显式导入所有 `./di` 之后，组合根才 `root.plugin(InversifyBridge)`。
// （反向顺序的后果见最后一条测试：插件静默消失，没有任何报错。）
import { I18nCompiletimePlugin } from '../frontend/di.ts'
import { HOST_I18N } from '../shared/index.ts'
import { configureMessages, t } from '../frontend/messages/index.ts'

/**
 * 自注册的判据：宿主**不写任何 i18n 代码**，只 `getAll(CompiletimePlugin)` 就能拿到这个插件，
 * 且 `apply()` 之后端口在容器与 Cordis 两边同时可读。
 *
 * 为什么值得存在：`./di` 漏导出、`phase` 写成 `after-app` 而依赖 `before-app` 的配置中心、
 * `cordisValue` 漏传 —— 这三种错误都不会在 `tsc` 阶段暴露，只会表现成宿主启动后
 * 「词条全是键名」或「功能包装载即抛错」。
 */

/** 配置中心的最小替身：只提供 i18n 装配真正读到的字段。 */
const stubConfigurationCenter = (root: Context): void => {
  root.di.bindInstance(
    Symbol.for('host:configuration') as never,
    { value: { appConfig: { locale: 'zh-CN' } } } as never,
    { cordisValue: (value: never) => value }
  )
}

const boot = async (): Promise<Context> => {
  const root = new Context()
  await root.plugin(InversifyBridge)
  stubConfigurationCenter(root)
  return root
}

test('宿主只需 getAll(CompiletimePlugin) 就能拿到 i18n 插件', async () => {
  const root = await boot()
  const plugins = resolveCompiletimePluginOrder(root.di.getAll(CompiletimePlugin))
  assert.ok(
    plugins.some((plugin) => plugin instanceof I18nCompiletimePlugin),
    'i18n 插件没有通过 @Single(CompiletimePlugin) 进入清单'
  )
})

test('端口在 before-app 公布，依赖配置中心', async () => {
  const root = await boot()
  const [plugin] = root.di.getAll(CompiletimePlugin).filter((item) => item instanceof I18nCompiletimePlugin)
  assert.ok(plugin, '插件不在容器里')
  assert.equal(plugin.phase, 'before-app')
  // 显式依赖配置中心：没有它读不到语言；写成数组里的类引用比字符串更早暴露改名。
  assert.equal(plugin.dependsOn.length, 1)
  assert.match(plugin.dependsOn[0]?.name ?? '', /ConfigurationCenter/)
})

test('apply 之后端口在容器与 Cordis 两边是同一个对象', async () => {
  const root = await boot()
  configureMessages()
  await new I18nCompiletimePlugin().apply(root)

  const fromContainer = root.di.get(HOST_I18N)
  const fromCordis = root.get('host:i18n')
  assert.equal(fromContainer, fromCordis, 'cordisValue 没有原样投影端口')
  assert.equal(typeof (fromCordis as { registerMessages?: unknown }).registerMessages, 'function')
  assert.equal(fromContainer.locale(), 'zh-CN')
})

test('功能包 registerMessages 的词条同时进模块查表与端口翻译', async () => {
  const root = await boot()
  configureMessages()
  await new I18nCompiletimePlugin().apply(root)

  const port = root.di.get(HOST_I18N)
  port.registerMessages({ 'feature.state': '运行中' })
  assert.equal(t('feature.state'), '运行中', 'registerMessages 没有并入模块词表')
  assert.equal(port.translate('feature.state'), '运行中')
  // 壳词条仍然可用，且缺词条时返回键名而不是空白。
  assert.equal(port.translate('account.login'), '登录')
  assert.equal(port.translate('no.such.key'), 'no.such.key')
})

test('重复 apply 不叠加端口（重新装配后仍只有一个绑定）', async () => {
  const root = await boot()
  configureMessages()
  await new I18nCompiletimePlugin().apply(root)
  await new I18nCompiletimePlugin().apply(root)
  assert.equal(root.di.getAll(HOST_I18N).length, 1, 'bindInstance 应当先解绑旧绑定')
})

test('装配顺序反了（先建桥、后 import ./di）插件会静默消失', async () => {
  // 这条不是「期望行为」，是把宿主最贵的一类事故固化成断言：
  // `main.ts` 先 `root.plugin(InversifyBridge)` 再 import `./di`，插件不会进清单，
  // 也没有任何报错 —— 症状只有「词条全是键名」。用独立进程才能复现，
  // 所以这里用 `bun` 子进程跑一段最小脚本。
  const { spawnSync } = await import('node:child_process')
  const script = `
    import { Context } from '@deepseek-ai/cordis'
    import { InversifyBridge, CompiletimePlugin } from '@zjarlin/cordis-ext/frontend'
    const root = new Context()
    await root.plugin(InversifyBridge)
    await import(${JSON.stringify(new URL('../frontend/di.ts', import.meta.url).href)})
    console.log(root.di.getAll(CompiletimePlugin).filter((p) => p.id === '国际化').length)
  `
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: new URL('..', import.meta.url).pathname,
    encoding: 'utf8'
  })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout.trim(), '0', '顺序反了却仍能发现插件：说明它没有依赖登记时机，判据失效')
})
