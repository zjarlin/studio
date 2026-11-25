import {
    detectCanvasTheme,
    watchCanvasTheme,
    type CanvasTheme
} from '@studio/common/components/canvas-kernel/frontend/theme/canvas-theme.mjs'
import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'

// 宿主主题（html 上的 dark / light）的只读订阅。
// 状态色块必须与画布取同一套值：写死一份色表就会出现「色块是绿的、图元是另一个绿」。
export function useCanvasTheme(): Ref<CanvasTheme> {
    const theme = ref<CanvasTheme>(detectCanvasTheme())
    let stop = () => { }
    onMounted(() => {
        stop = watchCanvasTheme((next) => {
            theme.value = next
        })
    })
    onBeforeUnmount(() => stop())
    return theme
}
