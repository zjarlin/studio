import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { JSDOM } from 'jsdom'
import { compileScript, parse } from 'vue/compiler-sfc'
import ts from 'typescript'

// 用真实的页签组件驱动子运行器探针；不需要连接数据库。
test('点击切换子页会卸载旧表单，父操作区保留；设计态不会加载子页', async () => {
    const dom = new JSDOM('<div id="app"></div>')
    for (const key of ['document', 'Element', 'SVGElement']) globalThis[key] = dom.window[key]
    const { createApp, h, nextTick, onUnmounted, ref } = await import('vue')
    const filename = 'ScreenTabs.vue'
    const source = await readFile(new URL('../frontend/plugins/page-widgets/' + filename, import.meta.url), 'utf8')
    const compiled = compileScript(parse(source, { filename }).descriptor, { id: 'probe', inlineTemplate: true })
    const js = ts.transpile(compiled.content, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 })
    const module = { exports: {} }
    const requireFromTest = createRequire(import.meta.url)
    const TOKEN = Symbol.for('zjarlin.scada.embedded-screen')
    // SFC 编译成 CJS 后，相对导入按测试文件所在目录解析；把 token 模块映射成
    // 同一枚全局 symbol，组件与测试必须命中同一个容器键。
    const requireForSfc = (id) => id === './embedded-screen.ts'
        ? { EMBEDDED_SCREEN: TOKEN }
        : requireFromTest(id)
    new Function('require', 'exports', js)(requireForSfc, module.exports)
    const { createVueDiPlugin } = requireFromTest('@zjarlin/cordis-ext/frontend/vue')
    const { createStaticResolver } = requireFromTest('@zjarlin/cordis-ext/resolver')
    const editing = ref(false), disposed = [], requests = []
    const config = { tabs: [{ label: '邮件账号', screen: 'account' }, { label: '邮件模板', screen: 'template' }] }
    const app = createApp({ render: () => h('main', [h('input'), h(module.exports.default, { config, editing: editing.value })]) })
    app.use(createVueDiPlugin(createStaticResolver([[TOKEN, { props: ['screen'], setup(props) {
        onUnmounted(() => disposed.push(props.screen))
        return () => h('button', { class: 'submit', onClick: () => requests.push(props.screen) }, '提交')
    } }]])))
    try {
        app.mount('#app')
        const toolbar = document.querySelector('input')
        toolbar.value = '公共操作区'
        document.querySelector('.submit').click()
        document.querySelectorAll('nav button')[1].click()
        await nextTick()
        document.querySelector('.submit').click()
        assert.deepEqual(requests, ['account', 'template'])
        assert.deepEqual(disposed, ['account'])
        assert.equal(document.querySelector('input').value, '公共操作区')
        editing.value = true
        await nextTick()
        assert.deepEqual(disposed, ['account', 'template'])
        assert.equal(document.querySelector('.submit'), null)
    } finally { app.unmount(); dom.window.close() }
})
