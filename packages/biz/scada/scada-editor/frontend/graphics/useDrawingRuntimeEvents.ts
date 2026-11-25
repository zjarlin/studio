import { createDrawingRuntimeEvents } from '@scada-kernel/graphics/runtime-events.mjs'
import type { DrawingReading } from '@scada-kernel/graphics/runtime.mjs'
import type { DrawingScene } from '@scada-kernel/graphics/scene.mjs'
import type { CanvasEventType } from '@studio/common/components/canvas-kernel/frontend/events/event-map.mjs'
import { onScopeDispose, watch } from 'vue'

/** 宿主提供已解析的真实读数；库负责运行态事件和计时器的生命周期。 */
export function useDrawingRuntimeEvents(options: {
    active: () => boolean
    context: () => string
    scene: () => DrawingScene | undefined
    readings: () => Record<string, DrawingReading>
    dispatch: (type: CanvasEventType, nodeId: string, value?: unknown) => void
}) {
    const events = createDrawingRuntimeEvents({ dispatch: options.dispatch })

    // 周期和绑定变化才重建计时器，轮询与时钟更新不改变周期起点。
    watch(
        () =>
            JSON.stringify({
                active: options.active(),
                context: options.context(),
                objects: [...(options.scene()?.nodes ?? []), ...(options.scene()?.shapes ?? [])].map(
                    (node) => ({
                        id: node.id,
                        binding: node.binding,
                        interval:
                            node.eventBindings?.find((binding) => binding.event === 'TIMER')?.intervalMillis ??
                            (node.eventBindings?.some((binding) => binding.event === 'TIMER') ? 1000 : undefined)
                    })
                )
            }),
        () => events.configure(options.active(), options.scene(), options.readings()),
        { immediate: true, flush: 'sync' }
    )

    watch(
        () => [options.active(), options.readings()] as const,
        ([active, readings]) => events.updateReadings(active, readings),
        { immediate: true, flush: 'post' }
    )

    onScopeDispose(events.dispose)
}
