// 「当前该画哪一份驾驶舱」的纯规则。
//
// 为什么单独成文：这段判断以前会散在面板组件的 computed 里，判的却是四条与 Vue 无关的
// 规则 —— 偏好指向哪个呈现器、呈现器没装怎么办、没选过默认用谁、谁都没有时是什么状态。
// 藏在 computed 里就只能靠浏览器点一遍；拆出来之后 `node --test` 能逐条钉住。
//
// 它返回**规格**而不是组件：面板据此决定渲染哪个 `component`，本模块不 import vue。

/**
 * 当前应当渲染的驾驶舱。
 *
 * @param {readonly {id: string, defaultSelection?: object}[]} contributions 已按 `order` 升序的呈现器
 * @param {{kind?: string, code?: string, title?: string}} config 偏好里的选择（可缺失）
 * @returns {{status: 'canvas' | 'fallback' | 'empty', contribution?: object,
 *   selection?: object, missingKind?: string}}
 *
 * 三种状态的含义：
 *   - `canvas`：偏好指向的呈现器在场，直接画它选中的那份画面；
 *   - `fallback`：没有选择，或选择指向的呈现器已卸载 —— 画第一个声明了
 *     `defaultSelection` 的呈现器，`missingKind` 有值时面板要说明「原呈现器不见了」；
 *   - `empty`：一个能当默认的呈现器都没有，面板显示空态（引导去插件市场安装）。
 *
 * 为什么「选中的呈现器没装」要回落而不是空态：呈现器是插件，可以随时装卸。
 * 卸载一个插件不该让首屏整块消失 —— 但也不能装作没事，所以回落后带 `missingKind`
 * 让面板把原因说出来。
 */
export function resolveCockpitView(contributions, config, forced) {
  const list = Array.isArray(contributions) ? contributions.filter(Boolean) : []
  const defaultContribution = list.find((item) => Boolean(item.defaultSelection))
  const kind = config && typeof config.kind === 'string' ? config.kind : ''
  const code = config && typeof config.code === 'string' ? config.code : ''

  // 固定画面（已发布页、预览、截图夹具）：不看偏好，直接画指定的那一份。
  // 呈现器优先用调用方指定的 `renderer`，其次用偏好里那个（同一套渲染器画别的画面很常见），
  // 最后落到声明了默认画面的呈现器 —— 这样「偏好没设过」也不会让固定画面打不开。
  if (forced && typeof forced.code === 'string' && forced.code) {
    const forcedKind = typeof forced.renderer === 'string' && forced.renderer ? forced.renderer : kind
    const target = (forcedKind && list.find((item) => item.id === forcedKind)) || defaultContribution
    if (!target) return { status: 'empty', missingKind: forcedKind || undefined }
    return {
      status: 'canvas',
      contribution: target,
      selection: { kind: target.id, code: forced.code, title: forced.title ?? forced.code }
    }
  }

  if (kind && code) {
    const matched = list.find((item) => item.id === kind)
    if (matched) {
      return {
        status: 'canvas',
        contribution: matched,
        selection: { kind, code, title: config.title ?? code }
      }
    }
    if (defaultContribution) {
      return {
        status: 'fallback',
        contribution: defaultContribution,
        selection: defaultContribution.defaultSelection,
        missingKind: kind
      }
    }
    return { status: 'empty', missingKind: kind }
  }

  if (defaultContribution) {
    return {
      status: 'fallback',
      contribution: defaultContribution,
      selection: defaultContribution.defaultSelection
    }
  }
  return { status: 'empty' }
}
