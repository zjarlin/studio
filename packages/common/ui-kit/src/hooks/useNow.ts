/**
 * 秒级时钟（锁屏页、状态栏时间显示）。
 *
 * 只依赖 dayjs 与 Vue 生命周期，与宿主 store / router 无关，因此放在 ui-kit；
 * 应用壳不再各自维护一份「setInterval + 星期文案」。
 */
import { reactive, toRefs } from 'vue'
import { tryOnMounted, tryOnUnmounted } from '@vueuse/core'
import { dateUtil } from '../utils/format-time'

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

export const useNow = (immediate = true) => {
  let timer: ReturnType<typeof setInterval> | undefined

  const state = reactive({
    year: 0,
    month: 0,
    week: '',
    day: 0,
    hour: '',
    minute: '',
    second: 0,
    meridiem: ''
  })

  const update = () => {
    const now = dateUtil()

    state.year = now.get('y')
    state.month = now.get('M') + 1
    state.week = '星期' + WEEKDAYS[now.day()]
    state.day = now.get('date')
    state.hour = now.format('HH')
    state.minute = now.format('mm')
    state.second = now.get('s')
    state.meridiem = now.format('A')
  }

  function start() {
    update()
    stop()
    timer = setInterval(() => update(), 1000)
  }

  function stop() {
    if (timer !== undefined) clearInterval(timer)
    timer = undefined
  }

  tryOnMounted(() => {
    if (immediate) start()
  })

  tryOnUnmounted(stop)

  return {
    ...toRefs(state),
    start,
    stop
  }
}
