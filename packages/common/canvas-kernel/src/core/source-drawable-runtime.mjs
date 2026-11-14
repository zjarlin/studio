// 此函数序列化后在 opaque-origin iframe 内执行，不能捕获宿主模块变量。
export function installSourceDrawable(channel, reply) {
  let canvas, root, context, frame = 0, generation, run = 0, waiting = false, disposed = false
  let watchdog, active = false, dirty = false, continuous = false, failed = false, desiredEnabled = false
  let changes, bodyChanges
  let initialBodyNodes
  document.addEventListener('scada:source-body-ready', () => {
    initialBodyNodes = new Set(document.body.childNodes)
  }, { once: true })
  const report = (kind, values = {}) => parent.postMessage({ channel: reply, kind, generation, ...values }, '*')
  function stop(reason) {
    run++
    active = false
    cancelAnimationFrame(frame)
    clearTimeout(watchdog)
    watchdog = undefined
    changes?.disconnect()
    bodyChanges?.disconnect()
    waiting = false
    if (!['requested-dom', 'reconfigure', 'unmounted'].includes(reason)) failed = true
    if (root && canvas) {
      const focused = document.activeElement
      while (root.firstChild) document.body.insertBefore(root.firstChild, canvas)
      canvas.remove()
      if (focused instanceof HTMLElement && focused.isConnected) focused.focus({ preventScroll: true })
    }
    canvas = root = context = undefined
    if (!disposed) report('source-dom', { reason })
  }
  function request() {
    dirty = true
    if (!active || waiting || document.hidden || disposed) return
    try {
      canvas.requestPaint()
      if (!watchdog) watchdog = setTimeout(() => stop('paint-timeout'), 2000)
    } catch (error) { stop(String(error)) }
  }
  async function paint() {
    if (!active || waiting || disposed) return
    const current = generation
    const currentRun = run
    waiting = true
    dirty = false
    clearTimeout(watchdog)
    watchdog = undefined
    try {
      const width = innerWidth, height = innerHeight
      const ratio = Math.min(devicePixelRatio || 1, 2)
      const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio)
      if (!width || !height || pixelWidth > 4096 || pixelHeight > 4096 || pixelWidth * pixelHeight > 8388608) throw new Error('size-budget')
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight
      context.resetTransform()
      context.clearRect(0, 0, pixelWidth, pixelHeight)
      context.scale(ratio, ratio)
      const matrix = context.drawElementImage(root, 0, 0, width, height)
      if (matrix) canvas.updateElementGeometry(root, { canvasTransform: matrix })
      const bitmap = await createImageBitmap(canvas)
      if (!active || disposed || current !== generation || currentRun !== run) { bitmap.close(); return }
      try {
        parent.postMessage({ channel: reply, kind: 'source-bitmap', generation, bitmap }, '*', [bitmap])
        watchdog = setTimeout(() => stop('bitmap-ack-timeout'), 2000)
      } catch (error) { bitmap.close(); throw error }
    } catch (error) { stop(String(error)) }
  }
  function start(expectedGeneration = generation) {
    if (disposed || active || failed || !desiredEnabled || expectedGeneration !== generation || !document.body) return
    // 作者脚本启动后已插入body的Teleport锚点也不能搬动；不能只观察后续弹层。
    if (!initialBodyNodes) { report('source-dom', { reason: 'unsealed-document' }); return }
    const extra = [...document.body.childNodes].some(node => !initialBodyNodes.has(node) && node.nodeName !== 'SCRIPT')
    if (extra) { stop('body-teleport'); return }
    canvas = document.createElement('canvas')
    context = canvas.getContext('2d')
    if (typeof createImageBitmap !== 'function' || typeof context?.drawElementImage !== 'function' || typeof canvas.requestPaint !== 'function' || typeof canvas.updateElementGeometry !== 'function') {
      canvas = undefined
      report('source-dom', { reason: 'unsupported' })
      return
    }
    canvas.setAttribute('content' in canvas ? 'content' : 'layoutsubtree', 'content' in canvas ? 'drawable' : '')
    canvas.style.cssText = 'display:block;position:absolute;inset:0;width:100%;height:100%;'
    root = document.createElement('div')
    root.setAttribute('drawable', '')
    root.style.cssText = 'position:relative;width:100vw;height:100vh;overflow:hidden;'
    root.style.background = getComputedStyle(document.body).background
    const focused = document.activeElement
    while (document.body.firstChild) root.appendChild(document.body.firstChild)
    canvas.appendChild(root)
    document.body.appendChild(canvas)
    if (focused instanceof HTMLElement && focused.isConnected) focused.focus({ preventScroll: true })
    active = true
    canvas.addEventListener('paint', paint)
    changes = new MutationObserver(request)
    changes.observe(root, { subtree: true, attributes: true, childList: true, characterData: true })
    // Teleport 的锚点归原 target；不搬新节点，回到同一实例的 DOM 渲染。
    bodyChanges = new MutationObserver(() => {
      if ([...document.body.childNodes].some(node => node !== canvas)) stop('body-teleport')
    })
    bodyChanges.observe(document.body, { childList: true })
    request()
  }
  addEventListener('message', event => {
    const data = event.data
    if (event.source !== parent || data?.channel !== channel) return
    if (data.kind === 'source-config') {
      if (data.generation !== generation) { stop('reconfigure'); generation = data.generation; failed = false }
      desiredEnabled = data.enabled === true
      continuous = data.continuous === true
      if (desiredEnabled) {
        const requestedGeneration = generation
        if (document.readyState === 'loading') addEventListener('DOMContentLoaded', () => start(requestedGeneration), { once: true })
        else { start(); if (active) request() }
      } else stop('requested-dom')
    }
    if (data.kind === 'source-ack' && data.generation === generation && active) {
      waiting = false
      clearTimeout(watchdog)
      watchdog = undefined
      if (dirty || continuous) frame = requestAnimationFrame(request)
    }
  })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) request() })
  for (const name of ['input', 'change', 'focusin', 'focusout', 'selectionchange', 'pointerover', 'pointerout', 'keydown', 'keyup', 'scroll']) {
    document.addEventListener(name, request, { capture: true, passive: true })
  }
  addEventListener('resize', request)
  addEventListener('pagehide', () => { disposed = true; stop('unmounted') })
}

export function sourceDrawableScript(channel, reply) {
  return `(${installSourceDrawable.toString()})(${JSON.stringify(channel)},${JSON.stringify(reply)});`
}
