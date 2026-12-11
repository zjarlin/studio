import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

// 静态门禁：本包的 `login.*` 词条必须与用到它们的组件同包，且组件只能从宿主端口查表。
//
// 三条断言各钉一个曾经真实出现过的故障：
//   1. 组件里用了 `t('login.xxx')` 但 `messages.ts` 没有这个键 —— 界面上直接出现键名，
//      而且只有走到那个分支（例如导出失败）才会被发现。
//   2. 词表里留下没有任何消费方的死键 —— 改名 / 删功能后没人清理，下一代人不敢删。
//   3. 包内又长出一个 `frontend/i18n.ts` 之类的本地查表函数 —— 它先读包内中文表，
//      宿主与下游给的译文永远轮不到，症状是「切了语言只有登录页还是中文」。

const here = path.dirname(fileURLToPath(import.meta.url))
const frontend = path.join(here, '..', 'frontend')
const read = (name) => fs.readFileSync(path.join(frontend, name), 'utf8')

/**
 * 去掉注释后的源码。
 *
 * 断言「有没有某个调用」必须看代码，不看注释 —— 这两个文件里恰好都**用注释讨论**
 * `registerMessages` 该放哪，正则匹配原文会把注释当成调用，测试永远红。
 */
const code = (name) =>
  read(name)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '$1')

/** 组件源码：桌面与移动端的全部 .vue，加市场条目的 .ts。 */
const sources = [
  'ImagePicker.vue',
  'LoginPage.vue',
  'LoginPresentation.vue',
  'LoginPreviewDialog.vue',
  'LoginSettings.vue',
  'LoginSettingsTab.vue',
  'mobile/MobileLoginPage.vue',
  'cordis-plugin.ts'
]

/**
 * 源码里出现过的全部 `login.*` 键。
 *
 * 不只看 `t('…')`：模板字符串（``t(`login.${entry}`)``）与「先算键名再翻译」
 * （`LoginSettings` 的导出错误、`ImagePicker` 的读图错误）都会把键写在别处，
 * 只匹配字面量调用会把活键误判成死键。
 *
 * 对模板拼接的那两种，后缀本身在同一个文件里是以字符串字面量列出来的
 * （`['showBrand', 'showTenant', …]`、`'login.imageReadFailed'`），所以
 * 「文件里有 `login.${` 时，把该文件里出现过的所有后缀拼回前缀」是准确的做法。
 */
function loginKeysIn(text, declared) {
  const keys = new Set(
    [...text.matchAll(/'login\.[A-Za-z0-9_.]*'/g)].map((match) => match[0].slice(1, -1))
  )
  if (text.includes('login.${')) {
    for (const key of declared) {
      const suffix = key.slice('login.'.length)
      if (text.includes(`'${suffix}'`)) keys.add(key)
    }
  }
  return keys
}

function declaredKeys(text) {
  return new Set([...text.matchAll(/^\s*'([^']+)'\s*:/gm)].map((match) => match[1]))
}

test('组件用到的 login.* 键全部在同一包的词表里', () => {
  const declared = declaredKeys(read('messages.ts'))
  const missing = []
  for (const source of sources) {
    for (const key of loginKeysIn(read(source), declared)) {
      if (!declared.has(key)) missing.push(`${source}: ${key}`)
    }
  }
  assert.deepEqual(missing, [], '这些键没有词条，界面会直出键名')
  assert.ok(declared.size > 0, '词表是空的')
})

test('词表里的每个键都有消费方（防改名后留下死键）', () => {
  const declared = declaredKeys(read('messages.ts'))
  const used = new Set()
  for (const source of sources) {
    for (const key of loginKeysIn(read(source), declared)) used.add(key)
  }
  const dead = [...declared].filter((key) => !used.has(key))
  assert.deepEqual(dead, [], '这些键没有任何消费方，改名或删除功能时不要留下死词条')
})

test('组件只从宿主端口查表，包内不保留自己的查表函数', () => {
  for (const source of sources) {
    const text = read(source)
    const imports = [...text.matchAll(/import\s*\{([^}]*)\}\s*from\s*'([^']+)'/g)].map((match) => ({
      names: match[1],
      from: match[2]
    }))
    const tImport = imports.find((item) => /(^|,)\s*t\s*(,|$)/.test(item.names))
    if (!tImport) continue
    assert.equal(
      tImport.from,
      '@zjarlin/i18n/host',
      `${source} 的 t 必须来自宿主端口；包内自查表会绕开 appConfig.locale`
    )
  }
  assert.equal(fs.existsSync(path.join(frontend, 'i18n.ts')), false, 'frontend/i18n.ts 不得复活')
})

test('词条在 after-app 注册（早于 final 的 mount），而不是在市场条目里', () => {
  const di = read('di.ts')
  // `after-app` 是唯一正确的阶段：`before-app` 时 i18n 端口刚发布（端口在 before-app 建），
  // `final` 时应用已经 `mount()`（登录页首帧已经画完），两头都会让首帧露出键名。
  assert.match(di, /phase\s*=\s*'after-app'/, '词条注册必须留在 after-app')
  assert.match(di, /registerMessages\(messages\)/, './di 没有把 login.* 并入宿主词表')
  assert.match(di, /@Single\(CompiletimePlugin\)/, './di 里的插件没有登记进组合根')

  // 市场条目在 final 阶段才 apply：在这里注册会让首帧的登录页直出键名。
  assert.equal(
    /registerMessages/.test(code('cordis-plugin.ts')),
    false,
    '市场条目不得注册词条：它比 mount 晚'
  )

  // `title` 必须是 getter：模块体在 i18n 端口发布前就执行（宿主真实注册模块（`ui/src/host/registrations.ts`）
  // 静态 import 本文件），字段初始化会把键名冻进去，设置抽屉永远显示 `login.tab`。
  assert.match(
    code('cordis-plugin.ts'),
    /get title\(\): string \{\s*return t\('login\.tab'\)/,
    '页签标题必须写成 getter，字段初始化会在端口就绪前冻成键名'
  )

  const manifest = JSON.parse(fs.readFileSync(path.join(here, '..', 'package.json'), 'utf8'))
  assert.equal(manifest.exports['./di'], './frontend/di.ts', '宿主依赖发现器只认 exports["./di"]')
  assert.ok(
    manifest.peerDependencies['@zjarlin/cordis-ext'],
    'di.ts 用了 cordis-ext，必须声明 peer'
  )
})
