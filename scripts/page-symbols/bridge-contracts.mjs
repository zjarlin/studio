import fs from 'node:fs'
import path from 'node:path'

const output = path.resolve(process.argv[2])
const manifest = JSON.parse(fs.readFileSync(path.join(output, 'manifest.json'), 'utf8'))
const contracts = {
  'host-auto-import': { capability: 'source-import-normalization', requirement: '使用宿主auto-import生成声明映射，将每个实际自由标识符显式import到源码包；不能用空函数替代。' },
  'host-global-component': { capability: 'source-component-imports', requirement: '按宿主组件注册与unplugin解析来源嵌入真实组件源码或精确npm依赖；不得component.key回挂旧页。' },
  'host-directive': { capability: 'permission-and-directive-context', requirement: 'v-meta需保持目录元数据并在编译期处理；权限指令通过宿主当前身份授权快照驱动，未授权默认拒绝。其余指令必须逐个注册实际实现。' },
  'host-context': { capability: 'router-and-state', requirement: '路由/Pinia必须有每个沙箱实例独立生命周期及宿主授权读写桥；不能偷偷创建空store使页面假运行。' },
  'host-source-service': { capability: 'host-service-rpc', requirement: '按具体import导出面提供request/router/cache/locale接口；HTTP经接口库code调用，宿主临时注入认证和租户，包内不得含凭据。' },
  'host-build-environment': { capability: 'build-configuration', requirement: '提取实际import.meta.env键，由宿主注入公开构建配置；不得将服务密钥展开到源码。' },
  'dynamic-import': { capability: 'closed-module-graph', requirement: '把真实动态候选模块枚举并嵌入静态工厂；不能允许运行态从网络下载源码。' },
  'nested-glob': { capability: 'closed-module-graph', requirement: '按原glob语义展开完整本地模块集合；不能跳过匹配文件。' },
  'unresolved-import': { capability: 'missing-source', requirement: '恢复真实缺失模块或经用户确认退役；不能伪造空组件。' },
  'uninstalled-package': { capability: 'exact-npm-dependency', requirement: '从宿主锁文件/安装目录核对精确版本，编译时解析和校验，禁止自动latest。' },
  'style-preprocessor': { capability: 'style-compiler', requirement: '按原lang编译并保留作用域、资源引用；不删除样式换取编译通过。' },
  'external-sfc-block': { capability: 'sfc-external-block', requirement: '将src所指向的真实script/style/template文件纳入闭包，保留源码来源。' },
  'binary-asset-requires-bundler': { capability: 'embedded-binary-assets', requirement: '把无损base64归档资源转换成受校验的data URL并重写准确引用，禁止丢弃资源。' }
}
const groups = Object.entries(contracts).map(([blocker, contract]) => ({
  blocker,
  ...contract,
  entries: manifest.entries.filter((entry) => entry.blockers.some((value) => value === blocker || value.startsWith(`${blocker}:`))).map((entry) => ({ entry: entry.entry, requirements: entry.blockers.filter((value) => value === blocker || value.startsWith(`${blocker}:`)) })),
  sourceModules: manifest.sources.filter((source) => source.blockers.some((value) => value === blocker || value.startsWith(`${blocker}:`))).map((source) => ({ path: source.path, requirements: source.blockers.filter((value) => value === blocker || value.startsWith(`${blocker}:`)), imports: source.imports }))
}))
fs.writeFileSync(path.join(output, 'bridge-contracts.json'), JSON.stringify({ version: 1, groups }, null, 2) + '\n')
console.log(JSON.stringify({ blockedEntries: manifest.entries.filter((entry) => entry.blockers.length).length, groups: groups.map((group) => ({ blocker: group.blocker, entries: group.entries.length })) }))
