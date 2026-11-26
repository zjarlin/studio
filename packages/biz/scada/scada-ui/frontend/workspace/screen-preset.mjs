// 新建画面时的初始图纸预设：大屏这一档给的是「已经分好区」的 1920×1080 空壳。
//
// 为什么不落在后端模板表：`list-templates` 在纯 HTTP 宿主里恒为空（见
// `scada-host/workspace/asset-client.ts` 的 `list-templates` 分支 —— 那一层没有按租户
// 隔离的模板目录）。把「能新建大屏」挂在那条链路上，等于让浏览器宿主永远建不出大屏。
// 预设描述的是「画布多大、分几块」，属于编辑器的知识，放前端纯函数最直接。
//
// 产出是**未校验**的原始图纸，调用方照常走 `save-drawing`，由 `validateScene` 决定
// 能不能落库 —— 预设不绕过任何一道校验，只是替用户省掉手画分区的功夫。

/** 一份 shape 的默认字段：`validateScene` 要求全部存在且取值有限。 */
const shape = (extra) => ({
    scale: 1,
    rotation: 0,
    stroke: 'none',
    strokeWidth: 0,
    text: '',
    fontSize: 16,
    ...extra
})

/** 空白画面：与 `emptyScene()` 同形，尺寸由调用方按预设覆盖。 */
const blankScene = (width, height) => ({
    version: 1,
    width,
    height,
    nodes: [],
    connections: [],
    shapes: []
})

/**
 * 16:9 驾驶舱：顶部标题条 + 四张指标卡 + 主图区 + 右侧栏 + 底部状态条。
 *
 * 只放「位置」，不预设任何图元实例：图元要靠绑定才有意义，
 * 预置一个没有绑定的仪表盘只会在运行态显示一个 0。
 */
function cockpitScene() {
    const scene = blankScene(1920, 1080)
    scene.shapes = [
        shape({ id: 'titleBar', kind: 'rectangle', x: 0, y: 0, width: 1920, height: 96, fill: '#0b1a2b', stroke: '#1e3a5f', strokeWidth: 2 }),
        shape({ id: 'titleText', kind: 'text', x: 48, y: 26, width: 900, height: 48, fill: '#7dd3fc', fontSize: 34, text: '驾驶舱标题（双击改文字）' }),
        shape({ id: 'titleMeta', kind: 'text', x: 1460, y: 34, width: 420, height: 32, fill: '#94a3b8', fontSize: 20, text: '更新于 --:--' }),
        shape({ id: 'card1', kind: 'roundedRectangle', x: 48, y: 132, width: 420, height: 190, fill: '#0f2137', stroke: '#1e3a5f', strokeWidth: 2 }),
        shape({ id: 'card2', kind: 'roundedRectangle', x: 500, y: 132, width: 420, height: 190, fill: '#0f2137', stroke: '#1e3a5f', strokeWidth: 2 }),
        shape({ id: 'card3', kind: 'roundedRectangle', x: 952, y: 132, width: 420, height: 190, fill: '#0f2137', stroke: '#1e3a5f', strokeWidth: 2 }),
        shape({ id: 'card4', kind: 'roundedRectangle', x: 1404, y: 132, width: 468, height: 190, fill: '#0f2137', stroke: '#1e3a5f', strokeWidth: 2 }),
        shape({ id: 'mainArea', kind: 'rectangle', x: 48, y: 356, width: 1180, height: 640, fill: '#0d1a29', stroke: '#1e3a5f', strokeWidth: 2 }),
        shape({ id: 'sideArea', kind: 'rectangle', x: 1260, y: 356, width: 612, height: 640, fill: '#0d1a29', stroke: '#1e3a5f', strokeWidth: 2 }),
        shape({ id: 'statusBar', kind: 'rectangle', x: 0, y: 1026, width: 1920, height: 54, fill: '#0b1a2b', stroke: '#1e3a5f', strokeWidth: 2 })
    ]
    return scene
}

/** 9:16 竖屏：值班室立屏、手机上投屏用同一套分区，只是上下排。 */
function portraitScene() {
    const scene = blankScene(1080, 1920)
    scene.shapes = [
        shape({ id: 'titleBar', kind: 'rectangle', x: 0, y: 0, width: 1080, height: 140, fill: '#0b1a2b', stroke: '#1e3a5f', strokeWidth: 2 }),
        shape({ id: 'titleText', kind: 'text', x: 40, y: 44, width: 1000, height: 56, fill: '#7dd3fc', fontSize: 36, text: '竖屏大屏标题' }),
        shape({ id: 'card1', kind: 'roundedRectangle', x: 40, y: 180, width: 480, height: 300, fill: '#0f2137', stroke: '#1e3a5f', strokeWidth: 2 }),
        shape({ id: 'card2', kind: 'roundedRectangle', x: 560, y: 180, width: 480, height: 300, fill: '#0f2137', stroke: '#1e3a5f', strokeWidth: 2 }),
        shape({ id: 'card3', kind: 'roundedRectangle', x: 40, y: 520, width: 480, height: 300, fill: '#0f2137', stroke: '#1e3a5f', strokeWidth: 2 }),
        shape({ id: 'card4', kind: 'roundedRectangle', x: 560, y: 520, width: 480, height: 300, fill: '#0f2137', stroke: '#1e3a5f', strokeWidth: 2 }),
        shape({ id: 'mainArea', kind: 'rectangle', x: 40, y: 860, width: 1000, height: 940, fill: '#0d1a29', stroke: '#1e3a5f', strokeWidth: 2 }),
        shape({ id: 'statusBar', kind: 'rectangle', x: 0, y: 1840, width: 1080, height: 80, fill: '#0b1a2b', stroke: '#1e3a5f', strokeWidth: 2 })
    ]
    return scene
}

/**
 * 可选的初始画面。
 *
 * `label` 是词条键而不是文案：词条表在 `@scada-host/host/i18n.ts`，
 * 这个模块要保持零依赖（`node --test` 直接跑它）。
 */
export const SCREEN_PRESETS = [
    { id: 'blank', width: 1440, height: 900, label: 'scada.screenPresetBlank' },
    { id: 'cockpit', width: 1920, height: 1080, label: 'scada.screenPresetCockpit' },
    { id: 'portrait', width: 1080, height: 1920, label: 'scada.screenPresetPortrait' }
]

/** 是不是一个已知预设：对话框的 `form.preset` 可能是旧链接带进来的任意字符串。 */
export function isScreenPreset(value) {
    return SCREEN_PRESETS.some((preset) => preset.id === value)
}

/**
 * 按预设产出初始图纸。
 *
 * 未知/缺省一律给空白画面：新建画面不能因为一个拼错的 preset 就失败 ——
 * 用户要的是「先建出来」，画布尺寸随时能在编辑器里改。
 */
export function buildScreenScene(presetId) {
    if (presetId === 'cockpit') return cockpitScene()
    if (presetId === 'portrait') return portraitScene()
    return blankScene(1440, 900)
}

/** 预设的画布尺寸：新建后要在标题栏与矩阵里显示它，避免再从图纸里反推。 */
export function screenPresetSize(presetId) {
    const preset = SCREEN_PRESETS.find((item) => item.id === presetId) ?? SCREEN_PRESETS[0]
    return { width: preset.width, height: preset.height }
}
