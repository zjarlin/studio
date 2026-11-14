// 此函数原文内联进作者沙箱，只依赖显式传入的 Vue、组件和现有桥。
export function mountSourceComponent(Vue, component, scada, previewInputs) {
  const values = Vue.reactive({ value: 42, quality: 'good', state: 'idle', label: '示例设备', fillFraction: 0.6 })
  const inputs = Vue.reactive({ ...previewInputs })
  const events = new Set()
  const visited = new Set()
  function collectEvents(options) {
    if (!options || visited.has(options)) return
    visited.add(options)
    const declared = options.__sourceEmits ?? options.emits ?? []
    for (const event of Array.isArray(declared) ? declared : Object.keys(declared)) events.add(event)
    collectEvents(options.extends)
    for (const mixin of options.mixins ?? []) collectEvents(mixin)
  }
  collectEvents(component)
  const listeners = Object.fromEntries([...events].map(event => [
    'on' + event.charAt(0).toUpperCase() + event.slice(1),
    (...args) => scada.emitComponent(event, args)
  ]))
  function missingInputs(current) {
    const declared = component.__sourceProps ?? component.props ?? {}
    return Object.entries(declared).filter(([name, rule]) => rule?.required && current[name] === undefined).map(([name]) => name)
  }
  const app = Vue.createApp({ render: () => {
    const current = { ...values, ...inputs }
    const missing = missingInputs(current)
    // 删除必填输入时卸载子组件，保留应用与消息桥，补齐后重新创建有效实例。
    if (missing.length) return Vue.h('p', { role: 'alert' }, '请配置必填组件参数：' + missing.join('、'))
    return Vue.h(component, { ...current, ...listeners })
  } })
  app.config.errorHandler = error => { document.getElementById('symbol-vue-root').textContent = 'Vue 运行错误：' + error.message }
  let mounted = false
  function mountWhenReady() {
    if (mounted) return
    const current = { ...values, ...inputs }
    const missing = missingInputs(current)
    const root = typeof document === 'undefined' ? null : document.getElementById('symbol-vue-root')
    if (missing.length) {
      if (root) root.textContent = '请配置必填组件参数：' + missing.join('、')
      return
    }
    if (root) root.textContent = ''
    app.mount('#symbol-vue-root')
    mounted = true
  }
  scada.onMessage(message => {
    if (Object.hasOwn(message, 'componentProps')) {
      const next = message.componentProps
      if (!next || typeof next !== 'object' || Array.isArray(next)) throw new Error('组件参数必须为 JSON 对象')
      for (const key of Object.keys(next)) {
        if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('组件参数含保留字段')
      }
      // 参数是完整快照；删除配置字段必须恢复组件默认值，不能残留上次输入。
      for (const key of Object.keys(inputs)) if (!Object.hasOwn(next, key)) delete inputs[key]
      Object.assign(inputs, next)
    }
    const { componentProps, ...current } = message
    Object.assign(values, current)
    mountWhenReady()
  })
  mountWhenReady()
  scada.ready()
  return app
}
