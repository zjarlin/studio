import { anchorFor } from '@scada-kernel/graphics/selection-anchor.mjs';
import { computed, onBeforeUnmount, ref, watch, type Ref } from 'vue';

// 浮动工具条的定位与尺寸：把「量容器 / 量工具条 / 算锚点」从页面里抽出来，
// 页面只声明两个 ref 和一个几何取值函数，不再自己写 ResizeObserver。
const SIZE = { width: 0, height: 0 }

/**
 * @param geometry 返回选中的图元包围盒（世界坐标，含 scale/rotation）与当前 viewport；
 *                 `undefined` 表示没有选中或不可编辑，工具条就不出现。
 */
export function useSelectionBar<T>(geometry: () => { viewport: unknown; box: T } | undefined) {
    // 画布容器：尺寸变化只更新数字，不触发重画。
    const stage: Ref<HTMLElement | undefined> = ref()
    const stageSize = ref({ ...SIZE })
    // 工具条自身：宽度随图元名称与语言变化，夹取必须用实测值，否则贴右边会被裁掉半截。
    const bar: Ref<HTMLElement | undefined> = ref()
    const barSize = ref({ ...SIZE })

    const anchor = computed(() => {
        const target = geometry()
        if (!target || !stageSize.value.width) return undefined
        return anchorFor(target.viewport as never, target.box as never, stageSize.value, barSize.value)
    })

    const observers = (typeof ResizeObserver === 'undefined'
        ? [undefined, undefined]
        : [new ResizeObserver(measure(stageSize)), new ResizeObserver(measure(barSize))]) as [
            ResizeObserver | undefined,
            ResizeObserver | undefined
        ]

    // v-if 卸载时 ref 会变成 null 或注释节点：先清空尺寸再放弃注册，避免 observe 抛错。
    watch(
        stage,
        (element) => {
            observers[0]?.disconnect()
            if (!(element instanceof Element)) return
            stageSize.value = { width: element.clientWidth, height: element.clientHeight }
            observers[0]?.observe(element)
        },
        { flush: 'post' }
    )
    watch(
        bar,
        (element) => {
            observers[1]?.disconnect()
            if (!(element instanceof Element)) {
                // 回落到默认宽度，下次挂载再量。
                barSize.value = { ...SIZE }
                return
            }
            barSize.value = { width: element.clientWidth, height: element.clientHeight }
            observers[1]?.observe(element)
        },
        { flush: 'post' }
    )
    onBeforeUnmount(() => {
        observers[0]?.disconnect()
        observers[1]?.disconnect()
    })

    return { stage, stageSize, bar, barSize, anchor }
}

function measure(target: Ref<{ width: number; height: number }>) {
    return (entries: ResizeObserverEntry[]) => {
        const rect = entries[0]?.contentRect
        if (rect) target.value = { width: rect.width, height: rect.height }
    }
}
