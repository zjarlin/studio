// 前端分层门禁的三条硬规则。
//
// 背景：页面里各写各的类型与请求，看起来「只是省一次抽文件」，实际代价是
//   1. 类型定义散在 74 个 `.vue` 里，跨页面复用时只能靠复制，改一处要全仓 grep；
//   2. 同一份后端契约被镜像成 3 份局部 interface，字段一改就有两份是错的，
//      而 `vue-tsc` 因为返回 `any` 不会报错；
//   3. 页面直接 `import request from '@ui-kit/http'` 意味着「这个页面只能用装了
//      axios/fetch 门面的宿主」，换宿主或换数据源（演示数据、Electron sidecar）
//      就得改页面，注入点也就退化成摆设。
//
// 所以规则是可机械判定的三条：
//   A. `.vue` 的 `<script lang="ts">` 里不得出现模块级类型/模型/接口定义；
//   B. `.vue` 不得自己声明接口调用（API 模块）或直接持有传输层；
//   C. 每个功能包对外调用必须经 `shared` 里的服务契约 + `shared/api.ts`（`exports['./di']`）
//      里的 HTTP 默认实现，页面用 `useService` 取实现。
//   D. 该默认实现只能从容器取传输层（`@inject(HOST_REQUEST_CLIENT)`），不得直接 import 门面。
//   E. `backend/` 下不得再出现 `di.ts` —— 那里只放 ORM/Repository/Controller。
//
// 例外必须写进 `baseline.json` 的 `exceptions`，带「为什么」与「何时该消失」——
// 例外是债务台账，不是开关。
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { readScriptBlocks, readTypeScriptBlocks, loadTypeScript } from './sfc.mjs'
import { studioDir } from '../lib/packages.mjs'
import { readImports, readCallNames } from './imports.mjs'
import { createSpecResolver, isTestFile as isTestSource } from '../dead-code-check/index.mjs'

const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'examples', 'artifacts', 'public'])
/**
 * 「第二个宿主的 `main.ts`」不放在业务包里 —— 这条以前是按**文件名**豁免的
 * （包根 `PreviewWrapper.vue` 一律跳过规则 A/B），2026-12-02 整块删除。
 *
 * 为什么删：豁免的判据与它要表达的事对不上。
 *   1. 落点错了：装配知识归宿主（`ui/src/quickstart/`、`ui/scripts/component-shots/`），
 *      放进业务包等于让包反向依赖 `ui/` 的目录形状与依赖布局。
 *   2. 判据太宽：按文件名豁免，任何包根叫 `PreviewWrapper.vue` 的真页面都会被一起放行；
 *      而 `/examples/` 已被 `SKIP_DIRS` 跳过、`/scripts/fixtures/` 从来不存在，
 *      剩下唯一在用的是「文件名」那一条。
 *   3. 它守的那两个文件（`biz/iot/{iot-alert,iot-device}`）实测早就跑不起来：
 *      包在 `iot/` 子层里，配置里的 `ui/` 相对深度还停在搬迁前，`link-host-modules`
 *      找 `studio/ui/node_modules`。零 typecheck 覆盖 + 零绿灯，豁免只是在给死代码盖章。
 *
 * 需要单组件预览就写进宿主侧（`ui/scripts/**`，不被本门禁的规则 A/B 扫描），
 * 不要写进 `packages/**` 包根。
 */
const SOURCE_RE = /\.(vue|ts|tsx|mts|mjs|js)$/
/**
 * 测试文件不是交付物：它们会故意写出被拒绝的 import 说明符（`'axios'`、URL、`?raw`）
 * 来断言校验器拦得住，不能当成「这个包在用传输层」。
 */
const isTestFile = (file) => /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(toPosix(file))
const PAGE_RE = /\.(vue|tsx)$/

/** 直接持有传输层的写法：页面不该知道宿主是 axios、fetch 还是内存桩。 */
const TRANSPORT_SPECS = new Set([
  '@zjarlin/http',
  '@zjarlin/http/client',
  '@zjarlin/http/service',
  'axios',
  'ofetch',
  'ky'
])
/**
 * 只取端口契约（`HOST_REQUEST_CLIENT` 等 token 与类型）不算「持有传输层」。
 *
 * `shared/api.ts` 的正确写法就是 `@inject(EDEN_CLIENT)` 或下载/上传仍用的 `@inject(HOST_REQUEST_CLIENT)` —— 那必须先 import 这个 token；
 * 把契约入口也算成传输层，会让唯一正确的写法被判违规。
 */
const TRANSPORT_CONTRACT_SPECS = new Set(['@zjarlin/http/contract'])
/** 传输层方法名：`request.get(...)` / `$http.post(...)` 这类直接调用。 */
const TRANSPORT_CALL_RE = /^(request|http|\$http|client|axios)\.(get|post|put|patch|delete|download|upload|postOriginal|request)$/
/** 裸 `fetch(url, ...)`：返回类型本身就是 `any`，同样绕过了服务契约。 */
const RAW_FETCH = 'fetch'

const toPosix = (p) => p.split('\\').join('/')
const posixRelative = (from, to) => toPosix(relative(from, to))
const lineAt = (text, index) => text.slice(0, index).split('\n').length

function walk(dir, acc = []) {
  if (!existsSync(dir)) return acc
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walk(full, acc)
    else acc.push(full)
  }
  return acc
}

/**
 * 功能包根目录：`<studio/>packages/<bucket>/<name>`。
 *
 * 单独检出时没有 `studio/` 这一层，所以按 `appRoot` 求相对路径再匹配；不给 `appRoot`
 * 时退回「路径里任意位置出现 `studio/packages/…`」的旧口径（夹具与直接调用都用它）。
 * 两种形状都不能靠「把 `studio/` 当成可选前缀」硬猜：`packages/` 也可能是别人的目录。
 */
export function packageOf(file, appRoot) {
  const posix = toPosix(file)
  if (appRoot !== undefined) {
    const hit = /^(?:studio\/)?packages\/([^/]+)\/([^/]+)\//.exec(toPosix(relative(appRoot, file)))
    if (hit) return `${hit[1]}/${hit[2]}`
  }
  const hit = /studio\/packages\/([^/]+)\/([^/]+)\//.exec(posix)
  return hit ? `${hit[1]}/${hit[2]}` : null
}

/**
 * 一条规则的结果：
 *   { rule, file, line, package, message, scope }
 * `scope` 用来让 baseline 例外能只放行某一处，而不是整条规则。
 */
function problem(rule, file, appRoot, message, extra = {}) {
  return {
    rule,
    file: posixRelative(appRoot, file),
    package: packageOf(file, appRoot) ?? 'host',
    message,
    ...extra
  }
}

/**
 * 「宿主的某一棵树 + 功能包树」的源码绝对路径清单。
 *
 * `ui/src` / `ui/scripts` 只存在于宿主检出；studio 单独检出时它们不存在，`walk` 返回空，
 * 规则于是只查功能包 —— 这是正确行为，不是漏查：那些文件本来就不在这个仓库里。
 */
function hostAndStudio(appRoot, ...hostRelative) {
  return [...hostRelative.map((dir) => join(appRoot, dir)), studioDir(appRoot, 'packages')]
    .filter((dir) => existsSync(dir))
    .flatMap((dir) => walk(dir))
}

/** 禁止在前端引入另一套服务解析入口；Cordis 声明和 Inversify 装饰器不在此列。 */
export function checkVueInjection(appRoot, options = {}) {
  const ts = options.ts ?? loadTypeScript(appRoot)
  const files = options.files ?? hostAndStudio(appRoot, 'ui/src', 'ui/scripts')
  const findings = []
  for (const file of files) {
    if (!SOURCE_RE.test(file) || isTestFile(file)) continue
    const text = readFileSync(file, 'utf8')
    if (!/\binject\b/.test(text)) continue
    for (const { code, line } of file.endsWith('.vue') ? readScriptBlocks(text) : [{ code: text, line: 1 }]) {
      const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
      const namespaces = new Set()
      const report = node => findings.push(problem('vue-inject', file, appRoot,
        'Vue 组件服务统一用 useService（可选加 { optional: true }），局部数据可用 props。',
        { line: line + source.getLineAndCharacterOfPosition(node.getStart(source)).line }))
      for (const node of source.statements) {
        if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue
        if (!['vue', 'vue-demi', '@vue/runtime-core', '@vue/runtime-dom'].includes(node.moduleSpecifier?.text)) continue
        const bindings = node.importClause?.namedBindings ?? node.exportClause
        if (node.importClause?.name) namespaces.add(node.importClause.name.text)
        if (!bindings) continue
        if (ts.isNamespaceImport(bindings)) namespaces.add(bindings.name.text)
        for (const member of bindings.elements ?? []) {
          if ((member.propertyName ?? member.name).text === 'inject') report(member)
        }
      }
      if (namespaces.size) {
        const visit = node => {
          if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) &&
              namespaces.has(node.expression.text) && (node.name ?? node.argumentExpression)?.text === 'inject') report(node)
          ts.forEachChild(node, visit)
        }
        visit(source)
      }
    }
  }
  return findings
}

/** 功能包拥有服务键；容器桥只允许使用自身命名空间的全局 symbol。 */
export function checkHostTokenOwnership(appRoot, options = {}) {
  const ts = options.ts ?? loadTypeScript(appRoot)
  const dir = studioDir(appRoot, 'packages', 'common', 'infra', 'cordis-ext')
  const findings = []
  for (const file of walk(dir)) {
    if (!SOURCE_RE.test(file) || posixRelative(dir, file).startsWith('tests/')) continue
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
    const visit = (node) => {
      if (ts.isIdentifier(node) && /^(?:HOST_[A-Z\d_]+|Host\w+Port)$/.test(node.text)) return node
      if (ts.isStringLiteralLike(node)) {
        if (ts.isCallExpression(node.parent) && node.parent.expression.getText(source) === 'Symbol.for' &&
            !node.text.startsWith('zjarlin.di.')) return node
        // 通配转导不出现 token 名；桥既不依赖其他功能包，也不跨相对路径取它们的契约。
        if (node.parent.moduleSpecifier === node) {
          if (/^@zjarlin\/(?!cordis-ext(?:\/|$))/.test(node.text) || node.text.startsWith('@ui-kit/')) return node
          if (node.text.startsWith('.') && posixRelative(dir, resolve(dirname(file), node.text)).startsWith('../')) return node
        }
      }
      return ts.forEachChild(node, visit)
    }
    const hit = ts.forEachChild(source, visit)
    if (hit) {
      findings.push(problem('host-token-ownership', file, appRoot,
        '服务 token 及端口契约属于功能包的 shared，cordis-ext 不得定义、导入或转导。', {
          line: source.getLineAndCharacterOfPosition(hit.getStart(source)).line + 1
        }))
    }
  }
  return findings
}

/**
 * 规则 A：`.vue` 的 `<script lang="ts">` 里不得声明类型/模型/接口。
 *
 * 判定的是「模块级语句」：`interface` / `type` / `enum` / `class` / `namespace`。
 * 函数体内部的局部类型不在此列（那是实现细节，不是跨页面契约），
 * 但同样的局部类型如果表达的是后端契约，仍应下沉——这条由评审把握，门禁只管得住
 * 可机械判定的那部分。
 */
export function checkVueTypes(appRoot, options = {}) {
  const tsCache = new Map()
  const problems = []
  const files = options.files ?? hostAndStudio(appRoot, 'ui/src')
  const ts = options.ts ?? loadTypeScript(appRoot)
  const TYPE_KINDS = new Set(['InterfaceDeclaration', 'TypeAliasDeclaration', 'EnumDeclaration', 'ClassDeclaration', 'ModuleDeclaration'])
  for (const file of files) {
    if (!file.endsWith('.vue')) continue
    const text = readFileSync(file, 'utf8')
    for (const block of readTypeScriptBlocks(text)) {
      if (!tsCache.has(block.code)) {
        tsCache.set(block.code, ts.createSourceFile('block.ts', block.code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX))
      }
      const source = tsCache.get(block.code)
      for (const statement of source.statements) {
        if (!TYPE_KINDS.has(ts.SyntaxKind[statement.kind])) continue
        const pos = source.getLineAndCharacterOfPosition(statement.getStart(source))
        // `declare module 'x'` 的名字是字符串字面量，不是标识符；直接取值才能报出模块名。
        const name = statement.name?.text ?? statement.name?.escapedText ?? '(global)'
        problems.push(
          problem('vue-type-declaration', file, appRoot, `页面内声明了 ${ts.SyntaxKind[statement.kind]} ${name}；类型/模型/接口必须放到 shared`, {
            line: block.line + pos.line,
            symbol: String(name)
          })
        )
      }
    }
  }
  return dedupe(problems)
}

/**
 * 规则 D + 规则 E：功能包的默认实现住 `shared/api.ts`，且从容器取传输层。
 *
 * ## 为什么是 `shared/` 而不是 `backend/`
 *
 * `backend/` 是**服务端半边**：ORM、Repository、Controller、迁移与进程内端口。
 * `di.ts` 的职责不是那个 —— 它是「这个包对外的 API 默认实现」，只依赖 `shared/`
 * 的契约与 `HOST_REQUEST_CLIENT`，浏览器与 Node 两侧编译的是同一份代码。
 * 把它放在 `backend/` 会让 `./di` 读起来像「服务端装配」，与真正住在 `backend/`
 * 的 `GRM_DB` 实现混为一谈，也会诱导后来的包把「打哪个端点」的知识塞进服务端目录。
 *
 * 规则 E（`di-impl-in-backend`）：`backend/` 下不得再出现 `di.ts`。判据是文件是否存在，
 * 不看内容 —— 内容能用 `export * from '../shared/api.ts'` 包装绕过，落点不行。
 *
 * 规则 D（`di-transport-import`）：`import request from '@ui-kit/http'` 在 `di.ts` 里意味着
 * 「这个包只认进程里那一份门面单例」：应用壳与独立预览会互相覆盖，桩实现也只能靠全局
 * 开关切换。唯一的注入点是宿主绑定的 `HOST_REQUEST_CLIENT`
 * （`@zjarlin/ui-kit/shared/http`）。
 *
 * 传输层自己（提供 `./http` 或 `./shared/http` 导出的包）不受这两条约束。
 */
export function checkTransportInjection(appRoot, options = {}) {
  const packagesRoot = studioDir(appRoot, 'packages')
  const problems = []
  const manifests = options.manifests ?? collectManifests(packagesRoot)
  for (const manifest of manifests) {
    const dir = dirname(manifest.file)
    const legacy = join(dir, 'backend/di.ts')
    if (existsSync(legacy)) {
      problems.push(
        problem('di-impl-in-backend', legacy, appRoot, "backend/ 只放 ORM 实现；API 默认实现必须移到 shared/api.ts（exports['./di'] 同步改）", {
          line: 1,
          package: `${manifest.bucket}/${manifest.relative}`
        })
      )
    }
    const diFile = join(dir, 'shared/api.ts')
    if (!existsSync(diFile)) continue
    // 提供传输门面的包本身就是「请求实现」，它当然可以直接持有门面。
    if (
      manifest.exports?.['./http'] || manifest.exports?.['./shared/http'] ||
      manifest.exports?.['./contract'] || manifest.exports?.['./client']
    ) continue
    const code = readFileSync(diFile, 'utf8')
    for (const im of readImports(appRoot, code, { file: diFile, ts: options.ts })) {
      if (!TRANSPORT_SPECS.has(im.spec) || TRANSPORT_CONTRACT_SPECS.has(im.spec)) continue
      if (im.typeOnly) continue
      problems.push(
        problem('di-transport-import', diFile, appRoot, `shared/api.ts 直接 import 了请求门面 ${im.spec}；传输层必须用 @inject(HOST_REQUEST_CLIENT) 从容器取`, {
          line: im.line,
          package: `${manifest.bucket}/${manifest.relative}`
        })
      )
    }
  }
  return dedupe(problems)
}

/**
 * 规则 B：`.vue` 不得直接持有传输层、也不得自己声明 API 模块调用。
 */
export function checkVueTransport(appRoot, options = {}) {
  const files = options.files ?? hostAndStudio(appRoot, 'ui/src')
  const problems = []
  for (const file of files) {
    if (!file.endsWith('.vue')) continue
    const text = readFileSync(file, 'utf8')
    for (const block of readTypeScriptBlocks(text)) {
      for (const im of readImports(appRoot, block.code, { line: block.line, file, ts: options.ts })) {
        if (!TRANSPORT_SPECS.has(im.spec)) continue
        problems.push(
          problem('vue-transport-import', file, appRoot, `页面直接引用了传输层 ${im.spec}；接口必须经 shared 服务契约 + shared/api.ts 默认实现`, {
            line: im.line
          })
        )
      }
      for (const call of readCallNames(appRoot, block.code, { line: block.line, file, ts: options.ts })) {
        if (TRANSPORT_CALL_RE.test(call.name) || call.name === RAW_FETCH) {
          problems.push(
            problem('vue-direct-request', file, appRoot, `页面直接调用了 ${call.name}；请求必须收敛到 shared/api.ts 的 HTTP 实现`, {
              line: call.line
            })
          )
        }
      }
    }
  }
  return dedupe(problems)
}

/**
 * 规则 C：功能包的对外调用必须先有 `shared` 契约，再有 `shared/api.ts` 默认实现。
 *
 * 判据：包内出现 `@ui-kit/http` 等传输引用时，该包必须同时存在
 *   - `shared/index.ts`（或 `shared/` 下任一入口导出）里的服务契约；
 *   - `shared/api.ts`（`./di` 导出）里的 `@Single(...)` 默认实现。
 * 页面里的直接调用由规则 B 拦；这里拦「契约根本不存在」的包——否则页面只能退回直连。
 */
export function checkPackageServiceContract(appRoot, options = {}) {
  const packagesRoot = studioDir(appRoot, 'packages')
  const problems = []
  const manifests = options.manifests ?? collectManifests(packagesRoot)
  for (const manifest of manifests) {
    const dir = dirname(manifest.file)
    const pkg = `${manifest.bucket}/${manifest.relative}`
    const sources = walk(dir).filter((f) => SOURCE_RE.test(f) && !isTestFile(f))
    // 判据是「真的 import 了请求门面」，不是「文件里出现了 'axios' 这个词」：
    // 校验器自己的测试用例就是靠一串被拒绝的合格标识符（`'axios'`、`'https://…'`）
    // 来断言的，正则口径会把那份测试当成传输层使用者，再要求它配 shared/di。
    // 只 import 端口契约（token / 类型）不算「发起 HTTP」：那是消费端口，不是持有实现。
    // 契约已下沉到 `@zjarlin/http/contract` 后，ui-kit 这类包只剩这一种引用。
    const hasTransport = sources.some((f) =>
      readImports(appRoot, readFileSync(f, 'utf8'), { file: f, ts: options.ts })
        .some((im) => TRANSPORT_SPECS.has(im.spec) && !TRANSPORT_CONTRACT_SPECS.has(im.spec))
    )
    if (!hasTransport) continue
    const sharedEntry = ['shared/index.ts', 'shared/index.tsx', 'shared/http.ts'].find((p) => existsSync(join(dir, p)))
    const hasSharedExport = Boolean(manifest.exports?.['./shared'])
    const diTarget = manifest.exports?.['./di']
    const diPath = typeof diTarget === 'string' ? diTarget : undefined
    // 落点必须真的是 `shared/`：包根 `di.ts` 汇合两侧也接受（它与 shared/ 同级，
    // 不是服务端目录）；`backend/` 一律不行，那由规则 E 单独报。
    const hasDi = Boolean(diPath) && (diPath === './di.ts' || diPath === './shared/api.ts') && existsSync(join(dir, diPath.slice(2)))
    // 传输层自己就是「HTTP 默认实现」：ui-kit 提供 `@ui-kit/http` 门面，它不可能是
    // 「一个消费方」。判定口径是清单里导出了请求门面（`./http` 或 `./shared/http`）。
    // `@zjarlin/http` 自己就是传输层实现（`./contract` 导出端口、`./client` 导出实例）。
    const providesTransport = Boolean(
      manifest.exports?.['./contract'] || manifest.exports?.['./client'] ||
      manifest.exports?.['./http'] || manifest.exports?.['./shared/http']
    )
    if (providesTransport) continue
    if (!sharedEntry || !hasSharedExport) {
      problems.push(
        problem('package-missing-shared', manifest.file, appRoot, `${pkg} 发起了 HTTP 请求但没有 shared 服务契约（缺 shared/index.ts 或 exports['./shared']）`, {
          line: 1
        })
      )
    }
    if (!hasDi) {
      problems.push(
        problem('package-missing-di', manifest.file, appRoot, `${pkg} 有 HTTP 实现但没有 ./di 默认实现（缺 shared/api.ts 或 exports['./di']）`, {
          line: 1
        })
      )
    }
  }
  return dedupe(problems)
}

/**
 * 收集全部包的清单。
 *
 * 以前写死三层（`packages/<桶>/<包>/package.json`）。组态与物联被收进
 * `biz/scada/**`、`biz/iot/**` 之后，这一层读到的是**域目录** `biz/scada`：
 * 它自己既没有清单也没有前端产物，于是 20 个包一条规则都没查，
 * 门禁却照样报「通过」——`backend/di.ts` 全在域目录里也无人发现。
 *
 * 判据按目录内容而不是固定深度，与 `feature-package-check` 的
 * `collectPackageDirs` 同一口径：有 `package.json`（或有前端半边）就是包；
 * 两者都没有才当域目录再下钻一层，最多到 `<桶>/<域>/<包>`。
 * `bucket` 保留桶名、`relative` 记成 `域/包`（`package` 字段另行沿用清单里的 npm 名）。
 * 位置单独记在 `relative` 而不是 `name`：清单自身的 `name` 会覆盖展开顺序在后的同名字段。
 */
const PACKAGE_DIR_MARKERS = ['package.json', 'frontend', 'src', 'backend', 'shared', 'tests', 'views']

function collectManifests(packagesRoot) {
  const out = []
  if (!existsSync(packagesRoot)) return out
  const looksLikePackage = (dir) => PACKAGE_DIR_MARKERS.some((name) => existsSync(join(dir, name)))
  const collect = (dir, bucket, prefix, depth) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'node_modules' || entry.name.startsWith('.')) continue
      const child = join(dir, entry.name)
      const name = prefix ? `${prefix}/${entry.name}` : entry.name
      if (depth > 0 && looksLikePackage(child)) {
        const file = join(child, 'package.json')
        // 没有清单但有前端半边的半成品包照样收：它确实会发请求却无从声明 `./shared`，
        // 略过就等于「越不完整越不检查」。缺失清单本身由 feature-package-check 单独点名。
        if (!existsSync(file)) {
          out.push({ bucket, relative: name, file })
          continue
        }
        try {
          out.push({ bucket, relative: name, file, ...JSON.parse(readFileSync(file, 'utf8')) })
        } catch {
          // 清单解析失败由 feature-package-check 报；位置留着，规则仍按目录内容判。
          out.push({ bucket, relative: name, file })
        }
        continue
      }
      if (depth < 2) collect(child, depth === 0 ? entry.name : bucket, depth === 0 ? '' : name, depth + 1)
    }
  }
  collect(packagesRoot, '', '', 0)
  return out
}

function businessPackageDirs(manifests) {
  return manifests
    .filter(({ bucket }) => bucket === 'biz' || bucket === 'system')
    .map(({ file }) => dirname(file))
}

// tgm-ext 在包指南中明确公开这三个契约文件。它们存放在 backend/，只允许从公开入口取用，
// 且擦除类型后不可带入驱动或其它运行期模块。
const TGM_BROWSER_CONTRACTS = new Map([
  ['@zjarlin/tgm-ext/shared', 'vocabulary.ts'],
  ['@zjarlin/tgm-ext/contract', 'contract.ts'],
  ['@zjarlin/tgm-ext/drivers', 'drivers.ts']
])

function isBrowserContract(appRoot, ts, spec, target) {
  const filename = TGM_BROWSER_CONTRACTS.get(spec)
  if (!filename || target !== toPosix(studioDir(appRoot, 'packages/common/infra-backend/tgm-ext/backend', filename))) return false
  const { outputText } = ts.transpileModule(readFileSync(target, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, verbatimModuleSyntax: true }
  })
  return ts.preProcessFile(outputText, true, true).importedFiles.length === 0
}

/** 浏览器侧不得直接导入工作区包的服务端实现。按目标文件归属判，子路径可以叫任意名字。 */
export function checkPluginBackendImports(appRoot, options = {}) {
  const ts = options.ts ?? loadTypeScript(appRoot)
  const manifests = collectManifests(studioDir(appRoot, 'packages'))
  const packages = businessPackageDirs(manifests)
  const serverDirs = manifests.map(({ file }) => toPosix(join(dirname(file), 'backend')) + '/')
  const files = options.files ?? [
    ...packages.flatMap((dir) => ['frontend', 'mobile', 'shared'].flatMap((part) => walk(join(dir, part)))),
    ...walk(join(appRoot, 'ui/src'))
  ]
  const resolveSpec = createSpecResolver(appRoot, { browser: true })
  const findings = []
  for (const file of files) {
    if (!SOURCE_RE.test(file) || isTestSource(relative(appRoot, file))) continue
    const text = readFileSync(file, 'utf8')
    const blocks = file.endsWith('.vue') ? readScriptBlocks(text) : [{ code: text, line: 1 }]
    for (const { code, line } of blocks) {
      for (const { fileName: spec, pos } of ts.preProcessFile(code, true, true).importedFiles) {
        const target = resolveSpec(file, spec).file
        if (!target || !serverDirs.some((dir) => target.startsWith(dir))) continue
        if (isBrowserContract(appRoot, ts, spec, target)) continue
        findings.push(problem('plugin-backend-import', file, appRoot,
          `${spec} 指向工作区包的后端实现 ${posixRelative(appRoot, target)}，请使用公开的共享契约或浏览器入口。`,
          { line: line + lineAt(code, pos) - 1, symbol: spec }))
      }
    }
  }
  return findings
}

/**
 * 后端 Controller 只能依赖本功能包后端、shared 契约或宿主端口。
 *
 * 浏览器侧的 `plugin-backend-import` 只扫 `frontend/mobile/shared`，宿主规则只扫
 * `backend-ts/src/app/host`；如果这里不补一条，Controller 直接 import 另一个
 * `biz/**` 或 `system/**` 包的 backend 会让「功能包边界」看起来全绿。
 */
export function checkControllerPeerBackendImports(appRoot, options = {}) {
  const ts = options.ts ?? loadTypeScript(appRoot)
  const manifests = collectManifests(studioDir(appRoot, 'packages'))
  const featureManifests = manifests.filter(({ bucket }) => bucket === 'biz' || bucket === 'system')
  const packageDirs = featureManifests.map(({ file }) => toPosix(dirname(file)))
  const resolveSpec = createSpecResolver(appRoot)
  const findings = []

  const packageOf = (file) => {
    const normalized = toPosix(file)
    return packageDirs
      .filter((dir) => normalized === dir || normalized.startsWith(`${dir}/`))
      .sort((a, b) => b.length - a.length)[0]
  }

  for (const dir of packageDirs) {
    const sourcePackage = packageOf(dir)
    for (const file of walk(join(dir, 'backend', 'controller'))) {
      if (!SOURCE_RE.test(file) || isTestSource(relative(appRoot, file))) continue
      const code = readFileSync(file, 'utf8')
      for (const { fileName: spec, pos } of ts.preProcessFile(code, true, true).importedFiles) {
        const target = resolveSpec(file, spec).file
        if (!target) continue
        const targetPackage = packageOf(target)
        if (targetPackage === undefined || targetPackage === sourcePackage) continue
        if (!toPosix(target).startsWith(`${targetPackage}/backend/`)) continue
        // `system-api/backend` 是各功能的旧协议适配器与请求/错误公共层，不承载独立业务。
        if (posixRelative(studioDir(appRoot, 'packages'), targetPackage) === 'system/system-api') continue
        findings.push(problem(
          'controller-peer-backend-import',
          file,
          appRoot,
          `${spec} 指向另一个功能包的 backend（${posixRelative(appRoot, target)}）；Controller 必须依赖 shared 契约或宿主端口。`,
          { line: 1 + lineAt(code, pos) - 1, symbol: spec },
        ))
      }
    }
  }
  return findings
}

/** 后端宿主只登记包和端口；直接调用业务包的函数、构造或取出具体类，都会让该实现成为宿主启动依赖。 */
export function checkHostPluginImplementations(appRoot, options = {}) {
  const ts = options.ts ?? loadTypeScript(appRoot)
  const files = walk(join(appRoot, 'backend-ts/src/app/host')).filter((file) => SOURCE_RE.test(file) && !isTestSource(relative(appRoot, file)))
  if (!files.length) throw new Error('缺少 backend-ts/src/app/host 源码，宿主插件契约需要在宿主检出中执行')
  const serverDirs = businessPackageDirs(collectManifests(studioDir(appRoot, 'packages'))).map((dir) => toPosix(join(dir, 'backend')) + '/')
  const resolveSpec = createSpecResolver(appRoot)
  const compilerOptions = { noEmit: true, noLib: true, types: [], allowJs: true, module: ts.ModuleKind.ESNext }
  const compilerHost = ts.createCompilerHost(compilerOptions)
  // 只需仓内符号和再导出，第三方库的类型不参与「实现归哪个插件」的判断。
  compilerHost.resolveModuleNames = (specs, from) => specs.map((spec) => {
    const target = resolveSpec(from, spec).file
    return target && /\.[cm]?[jt]sx?$/.test(target) ? { resolvedFileName: target, extension: ts.extensionFromPath(target) } : undefined
  })
  const program = ts.createProgram(files, compilerOptions, compilerHost)
  const checker = program.getTypeChecker()
  const findings = []
  for (const file of files) {
    const source = program.getSourceFile(file)
    const reported = new Set()
    const inspect = (expression) => {
      const name = ts.isPropertyAccessExpression(expression) ? expression.name : expression
      if (!ts.isIdentifier(name)) return
      let symbol = checker.getSymbolAtLocation(name)
      if (symbol?.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol)
      const decl = symbol?.valueDeclaration
      if (!decl) return
      const target = toPosix(decl.getSourceFile().fileName)
      if (!serverDirs.some((dir) => target.startsWith(dir)) || reported.has(symbol)) return
      const concrete = ts.isClassDeclaration(decl) && !(ts.getCombinedModifierFlags(decl) & ts.ModifierFlags.Abstract)
      const declaredFunction = ts.isFunctionDeclaration(decl) && decl.body !== undefined
      const functionValue = ts.isVariableDeclaration(decl) && decl.initializer && (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer))
      if (!concrete && !declaredFunction && !functionValue) return
      reported.add(symbol)
      findings.push(problem('host-plugin-implementation', file, appRoot,
        `宿主使用了 ${symbol.name}（${posixRelative(appRoot, target)}），功能实现应由插件装配。`,
        { line: source.getLineAndCharacterOfPosition(name.getStart(source)).line + 1, symbol: symbol.name }))
    }
    const visit = (node) => {
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        inspect(node.expression)
        for (const argument of node.arguments ?? []) inspect(argument)
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return findings
}

/** 同一个位置可能被两条规则同时抓到（例如 import 与调用），去重后仍保留规则名。 */
function dedupe(problems) {
  const seen = new Set()
  return problems.filter((p) => {
    const key = `${p.rule}|${p.file}|${p.line}|${p.message}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export { walk as walkSourceFiles, toPosix, posixRelative }
