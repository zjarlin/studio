import { UiButton } from '@zjarlin/ui-overlay'
// 编译期降级的回归测试：v-hasPermi / v-hasRole 必须变成 v-if。
//
// 这里断言的是「产物里是条件分支」而不是「DOM 被隐藏」：只有 v-if 能保证
// 条件为假时组件不创建、setup 不执行、接口不被调用。
import { describe, expect, it } from 'vitest'
import { compileTemplate } from 'vue/compiler-sfc'
import { demotePermissionDirectives } from '../frontend/directive.ts'

function compile(source: string, options: { inline?: boolean } = {}) {
  const warnings: string[] = []
  const result = compileTemplate({
    source,
    filename: 'src/Demo.vue',
    id: 'demo',
    compilerOptions: {
      inline: options.inline ?? false,
      nodeTransforms: [
        demotePermissionDirectives({ warn: true, onWarn: (message) => warnings.push(message) }),
      ],
    },
  })
  expect(result.errors).toEqual([])
  return { code: result.code, warnings }
}

describe('permission-meta / 指令降级', () => {
  it('没有 v-if 时新增 v-if 分支', () => {
    const { code } = compile(`<div><UiButton v-hasPermi="['a']">x</UiButton></div>`)
    expect(code).toContain('_ctx.$hasPermi([\'a\'])')
    expect(code).toContain('_createCommentVNode("v-if"')
    expect(code).not.toContain('v-hasPermi')
  })

  it('已有 v-if 时相与，且不会出现 `_ctx.(` 这种坏前缀', () => {
    const { code } = compile(`<div><UiButton v-if="ok" v-hasPermi="['b']">x</UiButton></div>`)
    expect(code).toContain('(_ctx.ok) && (_ctx.$hasPermi([\'b\']))')
    expect(code).not.toContain('_ctx.(')
  })

  it('v-else 升级为 v-else-if', () => {
    const { code } = compile(
      `<div><UiButton v-if="p">p</UiButton><UiButton v-else v-hasPermi="['c']">z</UiButton></div>`
    )
    expect(code).toContain('_ctx.$hasPermi([\'c\'])')
    expect(code).toContain('_createCommentVNode("v-if"')
  })

  it('v-hasRole 走 $hasRole', () => {
    const { code } = compile(`<div><UiButton v-hasRole="['admin']">x</UiButton></div>`)
    expect(code).toContain('_ctx.$hasRole([\'admin\'])')
  })

  it('同一元素上的多个权限指令按「与」合并', () => {
    const { code } = compile(
      `<div><UiButton v-hasPermi="['a']" v-hasRole="['admin']">x</UiButton></div>`
    )
    expect(code).toContain('_ctx.$hasPermi([\'a\']) && _ctx.$hasRole([\'admin\'])')
  })

  it('template 标签同样支持', () => {
    const { code } = compile(`<div><template v-hasPermi="['a']"><UiButton>x</UiButton></template></div>`)
    expect(code).toContain('_ctx.$hasPermi([\'a\'])')
  })

  it('script setup 内联模式仍然解析到 _ctx', () => {
    const { code } = compile(`<div><UiButton v-hasPermi="['a']">x</UiButton></div>`, { inline: true })
    expect(code).toContain('$hasPermi')
    expect(code).toContain('_ctx.$hasPermi')
  })

  it('缺少表达式时按无权限处理并告警', () => {
    const { code, warnings } = compile(`<div><UiButton v-hasPermi>x</UiButton></div>`)
    expect(code).toContain('_ctx.$hasPermi([])')
    expect(warnings.join('\n')).toContain('缺少表达式')
  })

  it('打印文件名与位置，便于清点存量调用点', () => {
    const { warnings } = compile(`<div>\n  <UiButton v-hasPermi="['a']">x</UiButton>\n</div>`)
    expect(warnings.join('\n')).toContain('src/Demo.vue:2:')
    expect(warnings.join('\n')).toContain('<Auth')
  })
})
