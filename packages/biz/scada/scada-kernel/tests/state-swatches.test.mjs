import { SYMBOL_STATES, symbolPalette } from '@studio/common/components/canvas-kernel/frontend/catalog/catalog.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { stateSwatches } from '../frontend/graphics/state-swatches.mjs'

test('状态色块与画布调色板同源，四个状态各一档强调色', () => {
    const swatches = stateSwatches('dark')
    assert.deepEqual(
        swatches.map((swatch) => swatch.state),
        SYMBOL_STATES
    )
    for (const swatch of swatches) {
        // 关键断言：色块显示的颜色必须等于图元切换状态后实际渲染的 accent。
        assert.equal(swatch.color, symbolPalette(swatch.state, 'dark').accent)
    }
    // 四档必须互不相同，否则「换状态」在界面上看不出区别。
    assert.equal(new Set(swatches.map((swatch) => swatch.color)).size, SYMBOL_STATES.length)
})

test('深浅主题各取一套色，色块跟随宿主主题', () => {
    const dark = stateSwatches('dark')
    const light = stateSwatches('light')
    assert.deepEqual(
        light.map((swatch) => swatch.state),
        dark.map((swatch) => swatch.state)
    )
    for (let index = 0; index < dark.length; index += 1) {
        assert.equal(light[index].color, symbolPalette(dark[index].state, 'light').accent)
        assert.notEqual(light[index].color, dark[index].color)
    }
})

test('未知主题回落到深色，不返回空色块', () => {
    assert.deepEqual(stateSwatches('bogus'), stateSwatches('dark'))
})
