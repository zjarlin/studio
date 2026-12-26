import { defineComponent, h, onBeforeUnmount, onMounted, ref } from 'vue'

const passthrough = (name: string, tag = 'div', className = '') => defineComponent({
  name,
  inheritAttrs: false,
  setup(_, { attrs, slots }) {
    return () => h(tag, { ...attrs, class: [className, attrs.class] }, slots.default?.())
  }
})

export const BuiCard = defineComponent({
  name: 'BuiCard',
  inheritAttrs: false,
  setup(_, { attrs, slots }) {
    return () => h('section', { ...attrs, class: ['bui-card', attrs.class] }, [
      slots.header ? h('header', { class: 'bui-card__header' }, slots.header()) : null,
      h('div', { class: 'bui-card__body' }, slots.default?.()),
      slots.footer ? h('footer', { class: 'bui-card__footer' }, slots.footer()) : null
    ])
  }
})
export const BuiCollapseTransition = passthrough('BuiCollapseTransition')
export const BuiScrollbar = passthrough('BuiScrollbar', 'div', 'bui-scrollbar')
export const BuiSplitter = passthrough('BuiSplitter', 'div', 'bui-splitter')
export const BuiSplitterPanel = passthrough('BuiSplitterPanel', 'div', 'bui-splitter__panel')
export const BuiButtonGroup = passthrough('BuiButtonGroup', 'div', 'bui-button-group')

export const BuiProgress = defineComponent({
  name: 'BuiProgress',
  props: { percentage: { type: Number, default: 0 }, status: { type: String, default: '' }, textInside: Boolean, strokeWidth: { type: Number, default: 6 }, showText: { type: Boolean, default: true } },
  setup(props) {
    return () => h('div', { class: ['bui-progress', props.status ? `is-${props.status}` : ''], role: 'progressbar', 'aria-valuenow': props.percentage }, [
      h('div', { class: 'bui-progress__track', style: { height: `${props.strokeWidth}px` } }, [
        h('div', { class: 'bui-progress__bar', style: { width: `${Math.max(0, Math.min(100, props.percentage))}%` } }, props.textInside && props.showText ? `${props.percentage}%` : '')
      ]),
      !props.textInside && props.showText ? h('span', { class: 'bui-progress__text' }, `${props.percentage}%`) : null
    ])
  }
})

export const BuiBacktop = defineComponent({
  name: 'BuiBacktop',
  inheritAttrs: false,
  emits: ['click'],
  props: {
    visibilityHeight: { type: Number, default: 200 },
    target: { type: String, default: '' },
    right: { type: Number, default: 40 },
    bottom: { type: Number, default: 40 },
  },
  setup(props, { attrs, emit, slots }) {
    const visible = ref(false)
    let target: HTMLElement | null = null
    const readScrollTop = () => target?.scrollTop ?? window.scrollY
    const update = () => {
      visible.value = readScrollTop() > props.visibilityHeight
    }
    const scrollTarget = () => {
      if (target) {
        target.scrollTo({ top: 0, behavior: 'smooth' })
        return
      }
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
    const onClick = (event: MouseEvent) => {
      emit('click', event)
      scrollTarget()
    }
    onMounted(() => {
      target = props.target ? document.querySelector<HTMLElement>(props.target) : null
      ;(target ?? window).addEventListener('scroll', update, { passive: true })
      update()
    })
    onBeforeUnmount(() => {
      ;(target ?? window).removeEventListener('scroll', update)
    })
    return () => visible.value
      ? h('button', {
          ...attrs,
          type: 'button',
          class: ['bui-backtop', attrs.class],
          style: [attrs.style, { right: `${props.right}px`, bottom: `${props.bottom}px` }],
          'aria-label': '回到顶部',
          onClick,
        }, slots.default?.() ?? '↑')
      : null
  }
})

export const BuiImageViewer = defineComponent({
  name: 'BuiImageViewer',
  props: { urlList: { type: Array, default: () => [] }, initialIndex: { type: Number, default: 0 }, teleported: Boolean, zIndex: { type: Number, default: 3000 } },
  emits: ['close'],
  setup(props, { emit }) {
    return () => h('div', { class: 'bui-image-viewer', style: { zIndex: props.zIndex }, onClick: () => emit('close') }, [
      h('img', { src: String((props.urlList as unknown[])[props.initialIndex] ?? ''), alt: '预览' }),
      h('button', { type: 'button', class: 'bui-dialog__close', 'aria-label': '关闭', onClick: (event: Event) => { event.stopPropagation(); emit('close') } }, '×')
    ])
  }
})

export type TooltipInstance = { popperRef?: HTMLElement }
export type TableInstance = { clearSelection?: () => void; toggleRowSelection?: (...args: unknown[]) => void }
