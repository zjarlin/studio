// 内聚门禁的回归测试。
//
// 判据必须能被证明「抓得住」：这个工具存在的理由就是当初 `hooks/useForm.ts` 与
// `hooks/useCache.ts` 被放在一起而没人发现。所以夹具直接复刻那个形状 ——
// 如果哪一天有人把规则放宽到不再报它，这个用例会先红。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { checkCohesion } from '../index.mjs'
import { directoryCohesion, graphDistance, instability, lcom4, structuralDistance } from '../metrics.mjs'

const roots = []
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'cohesion-'))
  roots.push(root)
  mkdirSync(join(root, 'studio/packages'), { recursive: true })
  return root
}
const write = (root, rel, content) => {
  const file = join(root, rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
  return file
}
process.on('exit', () => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

/** 一个最小的 `package.json`：让包目录被识别，从而有 unit 可比。 */
const pkg = (root, rel, name) => write(root, `${rel}/package.json`, JSON.stringify({ name }))

test('LCOM4：互相引用的成员是 1 个分量，互不相干的是 2 个', () => {
  assert.deepEqual(lcom4([{ id: 'a', uses: ['b'] }, { id: 'b', uses: ['a'] }]).length, 1)
  assert.deepEqual(lcom4([{ id: 'a', uses: [] }, { id: 'b', uses: [] }]).length, 2)
})

test('structuralDistance：同目录 0，兄弟目录 1，跨层累加', () => {
  assert.equal(structuralDistance('a/b/c.ts', 'a/b/d.ts'), 2)
  assert.equal(structuralDistance('a/b/c.ts', 'a/b/c.ts'), 0)
  assert.equal(structuralDistance('a/b/c.ts', 'a/x/d.ts'), 4)
})

test('instability：不被依赖、依赖别人 = 1；反过来 = 0', () => {
  assert.equal(instability(0, 3), 1)
  assert.equal(instability(3, 0), 0)
  assert.equal(instability(0, 0), null)
})

test('抓得住：通用后缀目录里两件不相干的事被报出来（hooks/ 的原形状）', () => {
  const root = fixture()
  pkg(root, 'studio/packages/common/ui-kit', '@zjarlin/ui-kit')
  // `hooks/` 里两个文件，一个服务表单域、一个服务存储端口，彼此不引用。
  write(root, 'studio/packages/common/ui-kit/frontend/hooks/useForm.ts', 'export const useForm = 1\n')
  write(root, 'studio/packages/common/ui-kit/frontend/hooks/useCache.ts', 'export const useCache = 1\n')
  write(root, 'studio/packages/common/ui-kit/frontend/components/form/Form.vue', '<template><div/></template>\n')
  write(
    root,
    'studio/packages/common/ui-kit/frontend/hooks/useForm.ts',
    "import Form from '../components/form/Form.vue'\nexport const useForm = (Form)\n"
  )
  write(root, 'studio/packages/common/ui-kit/frontend/host/storage.ts', 'export const storage = 1\n')
  write(
    root,
    'studio/packages/common/ui-kit/frontend/hooks/useCache.ts',
    "import { storage } from '../host/storage.ts'\nexport const useCache = (storage)\n"
  )

  const { problems } = checkCohesion(root)
  const generic = problems.filter((p) => p.rule === 'generic-directory')
  assert.equal(generic.length, 1, 'hooks/ 应被判成「装着两件事」')
  assert.match(generic[0].file, /frontend\/hooks$/)
})

test('不误报：按领域命名的目录里两个文件互不引用不算问题', () => {
  const root = fixture()
  pkg(root, 'studio/packages/system/system-dict', '@zjarlin/system-dict-ui')
  // `shared/` 是 AGENTS.md 规定的分层，不是后缀垃圾桶。
  write(root, 'studio/packages/system/system-dict/shared/index.ts', 'export const a = 1\n')
  write(root, 'studio/packages/system/system-dict/shared/api.ts', 'export const b = 1\n')
  write(root, 'studio/packages/system/system-dict/frontend/dict-store.ts', 'export const c = 1\n')

  const { problems } = checkCohesion(root)
  assert.deepEqual(problems, [])
})

test('抓得住：通用后缀目录里的文件，协作对象全在别的目录（useForm 被落下）', () => {
  const root = fixture()
  pkg(root, 'studio/packages/common/ui-kit', '@zjarlin/ui-kit')
  write(root, 'studio/packages/common/ui-kit/frontend/components/form/Form.vue', '<template><div/></template>\n')
  write(root, 'studio/packages/common/ui-kit/frontend/components/form/types.ts', 'export interface P { a: 1 }\n')
  // `hooks/useForm.ts` 两条边都指向 `components/form/`，同目录里没人理它。
  write(
    root,
    'studio/packages/common/ui-kit/frontend/hooks/useForm.ts',
    "import Form from '../components/form/Form.vue'\nimport type { P } from '../components/form/types.ts'\nexport const useForm = (f: Form, p: P) => [f, p]\n"
  )
  write(root, 'studio/packages/common/ui-kit/frontend/hooks/useOther.ts', 'export const x = 1\n')

  const { problems } = checkCohesion(root)
  const outsider = problems.filter((p) => p.rule === 'outsider-file')
  assert.equal(outsider.length, 1, 'useForm 应被判成「被落下的那一个」')
  assert.match(outsider[0].file, /hooks\/useForm\.ts$/)
})

test('不误报：按领域命名的目录里，单向引用的分层结构不报', () => {
  const root = fixture()
  pkg(root, 'studio/packages/biz/iot/iot-device', '@zjarlin/iot-device-ui')
  write(root, 'studio/packages/biz/iot/iot-device/shared/index.ts', 'export const a = 1\n')
  write(root, 'studio/packages/biz/iot/iot-device/shared/http-service.ts', 'export const b = 1\n')
  // `backend/` 引用 `shared/` 是 AGENTS.md 规定的方向，不是错位。
  write(
    root,
    'studio/packages/biz/iot/iot-device/backend/remote.ts',
    "import { a } from '../shared/index.ts'\nimport { b } from '../shared/http-service.ts'\nexport const r = [a, b]\n"
  )

  const { problems } = checkCohesion(root)
  assert.deepEqual(problems, [])
})

test('directoryCohesion 与 graphDistance 在真实图上一致', () => {
  const root = fixture()
  pkg(root, 'studio/packages/common/ui-kit', '@zjarlin/ui-kit')
  write(root, 'studio/packages/common/ui-kit/frontend/components/form/Form.vue', '<template><div/></template>\n')
  write(
    root,
    'studio/packages/common/ui-kit/frontend/components/form/useForm.ts',
    "import Form from './Form.vue'\nexport const useForm = (f: Form) => f\n"
  )
  const { graph } = checkCohesion(root)
  const dir = join(root, 'studio/packages/common/ui-kit/frontend/components/form')
  const groups = directoryCohesion(graph, dir)
  assert.equal(groups.length, 1, 'Form.vue 与 useForm.ts 应当连通')

  const form = join(dir, 'Form.vue')
  const useForm = join(dir, 'useForm.ts')
  assert.equal(graphDistance(graph, useForm, form), 1)
})

test('裸包说明符（workspace 包名 + exports 子入口）也要进图', () => {
  // 跨包依赖有一半写成 `@zjarlin/xxx/sub` 而不是源码别名。漏掉它们会让
  // 「一步可达」的两个文件被算成 Infinity —— 结论从「很近」翻成「够不着」。
  const root = fixture()
  pkg(root, 'studio/packages/common/infra-ui/http', '@zjarlin/http')
  write(root, 'studio/packages/common/infra-ui/http/frontend/index.ts', 'export const a = 1\n')
  write(
    root,
    'studio/packages/common/infra-ui/http/package.json',
    JSON.stringify({ name: '@zjarlin/http', exports: { '.': './frontend/index.ts' } })
  )
  pkg(root, 'studio/packages/common/ui-kit', '@zjarlin/ui-kit')
  write(
    root,
    'studio/packages/common/ui-kit/frontend/client.ts',
    "import request from '@zjarlin/http'\nexport const c = request\n"
  )
  // workspace 的 `node_modules` 链接是裸包解析的入口。
  mkdirSync(join(root, 'ui/node_modules/@zjarlin'), { recursive: true })
  symlinkSync(
    join(root, 'studio/packages/common/infra-ui/http'),
    join(root, 'ui/node_modules/@zjarlin/http'),
    'dir'
  )

  const { graph } = checkCohesion(root)
  const from = join(root, 'studio/packages/common/ui-kit/frontend/client.ts')
  const to = join(root, 'studio/packages/common/infra-ui/http/frontend/index.ts')
  assert.equal(graphDistance(graph, from, to), 1, '裸包名应解析成真实文件并连边')
})
