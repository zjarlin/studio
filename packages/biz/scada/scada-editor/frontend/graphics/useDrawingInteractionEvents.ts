import { createDrawingInteractionEvents } from '@scada-kernel/graphics/interaction-events.mjs'
import type { DrawingScene } from '@scada-kernel/graphics/scene.mjs'
import type { CanvasEventType } from '@studio/common/components/canvas-kernel/frontend/events/event-map.mjs'
import { onMounted, onScopeDispose, watch } from 'vue'

function acceptsText(target: EventTarget | null) {
    return (
        target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
    )
}

/** 等价键只在运行态接管，文本输入控件保留浏览器原生键盘行为。 */
export function useDrawingInteractionEvents(options: {
    active: () => boolean
    scene: () => DrawingScene | undefined
    dispatch: (type: CanvasEventType, nodeId: string, value?: unknown) => void
}) {
    const interactions = createDrawingInteractionEvents({ dispatch: options.dispatch })

    watch(
        () => JSON.stringify({ active: options.active(), scene: options.scene() }),
        () => interactions.configure(options.active(), options.scene()),
        { immediate: true, flush: 'sync' }
    )

    function keydown(event: KeyboardEvent) {
        if (acceptsText(event.target)) return
        if (interactions.keydown(event)) event.preventDefault()
    }

    function keyup(event: KeyboardEvent) {
        if (acceptsText(event.target)) return
        if (interactions.keyup(event)) event.preventDefault()
    }

    function releaseAll() {
        interactions.releaseAll()
    }

    onMounted(() => {
        window.addEventListener('keydown', keydown)
        window.addEventListener('keyup', keyup)
        window.addEventListener('blur', releaseAll)
    })
    onScopeDispose(() => {
        window.removeEventListener('keydown', keydown)
        window.removeEventListener('keyup', keyup)
        window.removeEventListener('blur', releaseAll)
        interactions.dispose()
    })

    return { pointer: interactions.pointer }
}
