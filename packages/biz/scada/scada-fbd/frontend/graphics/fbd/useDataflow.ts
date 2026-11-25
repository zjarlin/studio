import type { DrawingReading } from '@scada-kernel/graphics/runtime.mjs'
import type { DrawingScene } from '@scada-kernel/graphics/scene.mjs'
import { shallowRef, watch, type Ref } from 'vue'
import type { DataflowResult } from './engine.mjs'

// 每轮只提交当前图和当前采样的结果；切页、改线、卸载都会使旧异步任务失效。
export function useDataflow(
    scene: Ref<DrawingScene>,
    readings: () => Record<string, DrawingReading> | undefined
) {
    const result = shallowRef<DataflowResult>({ blocks: {}, outputs: {} })
    const error = shallowRef('')
    watch(
        [scene, readings],
        async ([document, values], _, onCleanup) => {
            let cancelled = false
            onCleanup(() => {
                cancelled = true
            })
            result.value = { blocks: {}, outputs: {} }
            error.value = ''
            if (!document.nodes.some((node) => node.symbol.startsWith('fbd-'))) {
                return
            }
            try {
                const { createDataflow } = await import('./engine.mjs')
                if (cancelled) {
                    return
                }
                const computed = await createDataflow(document).run(values)
                if (!cancelled) {
                    result.value = computed
                }
            } catch (cause) {
                if (!cancelled) {
                    error.value = cause instanceof Error ? cause.message : String(cause)
                }
            }
        },
        { immediate: true }
    )
    return { result, error }
}
