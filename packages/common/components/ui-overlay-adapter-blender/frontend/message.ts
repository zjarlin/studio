import { defineComponent, h, render, type Component } from 'vue'

type MessageType = 'success' | 'warning' | 'error' | 'info'

function append(component: Component, props: Record<string, unknown> = {}) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const vnode = h(component, props)
  render(vnode, host)
  return () => {
    render(null, host)
    host.remove()
  }
}

const Toast = defineComponent({
  name: 'BuiMessage',
  props: { text: { type: String, required: true }, type: { type: String, default: 'info' } },
  setup(props) {
    return () => h('div', { class: ['bui-message', `is-${props.type}`], role: 'status' }, props.text)
  }
})

function show(type: MessageType, text: unknown, duration = 2400) {
  const close = append(Toast, { text: String(text), type })
  window.setTimeout(close, duration)
}

export const message = {
  success: (text: unknown, duration?: number) => show('success', text, duration),
  warning: (text: unknown, duration?: number) => show('warning', text, duration),
  error: (text: unknown, duration?: number) => show('error', text, duration),
  info: (text: unknown, duration?: number) => show('info', text, duration),
  closeAll: () => document.querySelectorAll('.bui-message').forEach((element) => element.remove())
}

export type MessageBoxAction = 'confirm' | 'cancel' | 'close'
export interface MessageBoxOptions {
  title?: string
  message?: string
  type?: MessageType
  confirmButtonText?: string
  cancelButtonText?: string
  showCancelButton?: boolean
  inputValue?: string
  inputPlaceholder?: string
  inputPattern?: RegExp
  inputErrorMessage?: string
  inputValidator?: (value: string) => boolean | string
  dangerouslyUseHTMLString?: boolean
  [key: string]: unknown
}

function confirmBox(options: MessageBoxOptions, prompt = false) {
  return new Promise<{ value: string; action: MessageBoxAction }>((resolve, reject) => {
    const overlay = document.createElement('div')
    overlay.className = 'bui-dialog__overlay'
    overlay.setAttribute('role', 'dialog')
    overlay.setAttribute('aria-modal', 'true')
    overlay.innerHTML = `
      <div class="bui-dialog" style="width:min(420px,92vw)">
        <div class="bui-dialog__header"><span class="bui-dialog__title"></span></div>
        <div class="bui-dialog__body"></div>
        <div class="bui-dialog__footer">
          ${options.showCancelButton === false ? '' : '<button type="button" class="bui-button" data-action="cancel">取消</button>'}
          <button type="button" class="bui-button is-primary" data-action="confirm">确定</button>
        </div>
      </div>`
    const title = overlay.querySelector<HTMLElement>('.bui-dialog__title')!
    const body = overlay.querySelector<HTMLElement>('.bui-dialog__body')!
    const confirm = overlay.querySelector<HTMLButtonElement>('[data-action="confirm"]')!
    const cancel = overlay.querySelector<HTMLButtonElement>('[data-action="cancel"]')
    title.textContent = options.title ?? '提示'
    confirm.textContent = options.confirmButtonText ?? '确定'
    if (cancel) cancel.textContent = options.cancelButtonText ?? '取消'
    if (prompt) {
      const field = document.createElement('label')
      field.className = 'bui-message-box__field'
      const text = document.createElement('span')
      text.textContent = options.message ?? ''
      const input = document.createElement('input')
      input.className = 'bui-message-box__input'
      input.value = options.inputValue ?? ''
      input.placeholder = options.inputPlaceholder ?? ''
      field.append(text, input)
      body.append(field)
      window.setTimeout(() => { input.focus(); input.select() }, 0)
      confirm.addEventListener('click', () => {
        const value = input.value
        const invalid = options.inputPattern && !options.inputPattern.test(value)
          ? options.inputErrorMessage ?? '输入格式不正确'
          : options.inputValidator?.(value)
        if (typeof invalid === 'string') { input.setCustomValidity(invalid); input.reportValidity(); return }
        if (invalid === false) { input.setCustomValidity(options.inputErrorMessage ?? '输入不正确'); input.reportValidity(); return }
        done('confirm', value)
      })
    } else {
      body.textContent = options.message ?? ''
      confirm.addEventListener('click', () => done('confirm', ''))
    }
    cancel?.addEventListener('click', () => done('cancel', ''))
    const done = (action: MessageBoxAction, value: string) => {
      overlay.remove()
      document.removeEventListener('keydown', onKey)
      if (action === 'confirm') resolve({ value, action })
      else reject(action)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') done('cancel', '')
      if (event.key === 'Enter' && prompt) confirm.click()
    }
    document.addEventListener('keydown', onKey)
    document.body.appendChild(overlay)
    window.setTimeout(() => confirm.focus(), 0)
  })
}

export const messageBox = {
  confirm: (message: string, title?: string, options: MessageBoxOptions = {}) => confirmBox({ ...options, title, message }),
  alert: (message: string, title?: string, options: MessageBoxOptions = {}) => confirmBox({ ...options, title, message, showCancelButton: false }),
  prompt: (message: string, title?: string, options: MessageBoxOptions = {}) => confirmBox({ ...options, title, message }, true)
}

export const notification = {
  success: (options: { title?: string; message?: string } | string) => show('success', typeof options === 'string' ? options : [options.title, options.message].filter(Boolean).join('：')),
  warning: (options: { title?: string; message?: string } | string) => show('warning', typeof options === 'string' ? options : [options.title, options.message].filter(Boolean).join('：')),
  error: (options: { title?: string; message?: string } | string) => show('error', typeof options === 'string' ? options : [options.title, options.message].filter(Boolean).join('：')),
  info: (options: { title?: string; message?: string } | string) => show('info', typeof options === 'string' ? options : [options.title, options.message].filter(Boolean).join('：')),
  closeAll: message.closeAll
}
