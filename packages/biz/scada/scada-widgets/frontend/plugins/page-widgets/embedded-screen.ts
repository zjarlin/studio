import type { Token } from '@zjarlin/cordis-ext/resolver'
import type { Component } from 'vue'

/**
 * 子画面渲染组件：父画面通过 `bindScopedService` 提供，页签组件按容器读取。
 *
 * 值是一个函数式组件（参数 `{ screen }`），所以类型仍按 `Component` 表达；
 * 设计态没有渲染器时页签只显示目标画面名。
 */
export const EMBEDDED_SCREEN: Token<Component> = Symbol.for('zjarlin.scada.embedded-screen')
