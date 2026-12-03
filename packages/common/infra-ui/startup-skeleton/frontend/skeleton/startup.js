(() => {
  const skeleton = document.getElementById('studio-startup-skeleton')
  const app = document.getElementById('app')
  if (!app || app.firstElementChild) {
    skeleton.remove()
    return
  }

  const recovery = skeleton.querySelector('.studio-startup-recovery')
  recovery.querySelector('button').addEventListener('click', () => location.reload())
  const timer = setTimeout(() => {
    recovery.hidden = false
  }, 12000)

  // Vue 未解析完首个路由时可能只挂载注释。等实际内容出现再移除骨架。
  const observer = new MutationObserver(() => {
    if (!app.firstElementChild) {
      return
    }
    observer.disconnect()
    clearTimeout(timer)
    skeleton.remove()
  })
  observer.observe(app, { childList: true })
})()
