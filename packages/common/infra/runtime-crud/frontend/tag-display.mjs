/**
 * runtime-crud 列表列的标签显示口径。
 *
 * 元数据在 `option.column[]` 上写 `tag: true` 即把该列渲染成 el-tag；
 * 同时写 `dictType` 时，颜色以数据字典项的 `colorType` / `cssClass` 为准
 * （与「字典数据」页面里配的「颜色类型 / CSS Class」严格一致，改了字典立即生效）。
 * 没有 dictType、或字典项没配颜色时，才用下面的词表推断。
 *
 * 取字典那一跳留在组件：本文件是纯字符串规则，可直接回放验证；
 * Vue 侧负责从 `@zjarlin/system-dict-ui/dict` 的响应式 store 取字典项。
 */

const SUCCESS = /成功|已送达|启用|正常|通过|SENT|SUCCESS|ENABLED|ACTIVE/i
const DANGER = /失败|错误|异常|FAILED|ERROR|DISABLED|INVALID/i
const WARNING = /告警|警告|重试|待|初始化|等待|WARN|RETRYING|PENDING/i
const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

/**
 * @param {Record<string, unknown> | undefined} column 元数据列
 * @param {unknown} label Avue 字典映射后的单元格文本
 * @returns {'success' | 'warning' | 'danger' | 'info'}
 */
export function tagTypeOf(column, label) {
    const tag = column?.tag
    if (tag !== null && typeof tag === 'object') {
        const config = tag
        if (typeof config.type === 'string' && config.type !== '') return config.type
        const map = config.typeMap
        if (map && typeof map === 'object') {
            const mapped = map[String(label ?? '')]
            if (typeof mapped === 'string' && mapped !== '') return mapped
        }
    } else if (typeof tag === 'string' && tag !== '') {
        return tag
    }
    const text = String(label ?? '')
    if (SUCCESS.test(text)) return 'success'
    if (DANGER.test(text)) return 'danger'
    if (WARNING.test(text)) return 'warning'
    return 'info'
}

/** 只有显式标记了 tag 的列才接管渲染，其余列继续走 Avue 默认逻辑。 */
export function isTagColumn(column) {
    if (!column || typeof column !== 'object') return false
    return column.tag === true || (typeof column.tag === 'string' && column.tag !== '')
        || (column.tag !== null && typeof column.tag === 'object')
}

/**
 * 一次算出 el-tag 需要的全部绑定。
 *
 * `dictOption` 来自数据字典 store（按 dictType + value 命中）。字典的 colorType
 * 是权威；`cssClass` 若写成十六进制颜色就当自定义底色并把文字染白（与 DictTag
 * 组件同口径），否则作为普通 class 附加。字典没配颜色时才回退到词表推断。
 */
export function tagViewOf(column, label, dictOption) {
    const raw = dictOption?.colorType
    const configured = typeof raw === 'string' ? raw.trim() : ''
    // 命中字典项时一律按字典口径：没配颜色就是 el-tag 默认的 primary，
    // 不能退回词表——否则字典里刻意留空的项会被推断成别的颜色。
    const type = dictOption
        ? (configured === '' || configured === 'default' ? 'primary' : configured)
        : tagTypeOf(column, label)
    const css = typeof dictOption?.cssClass === 'string' ? dictOption.cssClass.trim() : ''
    const hex = HEX_COLOR.test(css) ? css : ''
    return {
        type,
        ...(hex ? { color: hex, style: { color: '#fff' } } : {}),
        ...(!hex && css ? { class: css } : {}),
    }
}
