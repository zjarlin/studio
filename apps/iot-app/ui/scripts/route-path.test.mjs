import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { getFirstLeafRoutePath } from '../src/utils/routePath.ts'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const uiRoot = path.resolve(scriptDirectory, '..')

test('官网菜单默认进入第一个管理页面', () => {
  const redirect = getFirstLeafRoutePath('/site', [{ path: 'home' }])
  assert.equal(redirect, '/site/home')
})

test('多级菜单默认进入第一个叶子页面', () => {
  const redirect = getFirstLeafRoutePath('/site', [
    {
      path: 'content',
      children: [{ path: 'news', children: [{ path: 'company' }] }]
    }
  ])
  assert.equal(redirect, '/site/content/news/company')
})

test('空子菜单保留当前路径', () => {
  assert.equal(getFirstLeafRoutePath('/site', []), '/site')
})

test('官网构建使用后台子路径和官网管理首页', async () => {
  const source = await readFile(path.join(uiRoot, '.env.official'), 'utf8')
  assert.match(source, /^VITE_BASE_PATH=\/admin\/$/m)
  assert.match(source, /^VITE_ROUTER_MODE=hash$/m)
  assert.match(source, /^VITE_HOME_PATH=\/site$/m)
})

test('租户关闭时认证页面不解析域名租户', async () => {
  const componentDirectory = path.join(uiRoot, 'src/views/Login/components')
  const componentNames = ['LoginForm.vue', 'RegisterForm.vue']

  for (const componentName of componentNames) {
    const source = await readFile(path.join(componentDirectory, componentName), 'utf8')
    assert.match(
      source,
      /const getTenantByWebsite = async \(\) => \{\s+if \([^\n]+\.tenantEnable !== 'true'\) \{\s+return\s+\}/,
      `${componentName} 必须在租户关闭时跳过域名租户请求`
    )
  }
})
