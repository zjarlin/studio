// 新建画面的预设规则：尺寸、分区、以及「未知 id 不能把新建弄失败」。
//
// 之所以值得单测：这些形状最终要过 `validateScene`（在画布内核里）。预设写错一个字段
// （比如多边形少了 points、颜色写成 `transparent`）时，症状是「点了新建，什么都建不出来」，
// 而错误来自另一个包 —— 在这里钉住就不必每次从画布内核反推。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { validateScene } from '../../scada-kernel/frontend/graphics/scene.mjs'
import {
    SCREEN_PRESETS,
    buildScreenScene,
    isScreenPreset,
    screenPresetSize
} from '../frontend/workspace/screen-preset.mjs'

test('每个预设产出的图纸都能通过画布内核的场景校验', () => {
    for (const preset of SCREEN_PRESETS) {
        const scene = buildScreenScene(preset.id)
        assert.equal(scene.width, preset.width, `${preset.id} 宽`)
        assert.equal(scene.height, preset.height, `${preset.id} 高`)
        // 第二个参数是图元目录：这批预设只用基本图形，不需要任何图元定义。
        assert.doesNotThrow(() => validateScene(scene, []), `${preset.id} 必须合法`)
    }
})

test('大屏预设给的是分区空壳，不是一堆没绑定的仪表盘', () => {
    const scene = buildScreenScene('cockpit')
    assert.equal(scene.nodes.length, 0, '不预置图元实例')
    assert.ok(scene.shapes.length >= 8, '至少有标题条 + 四张卡 + 主图区 + 侧栏 + 状态条')
    const ids = scene.shapes.map((item) => item.id)
    assert.equal(new Set(ids).size, ids.length, 'id 不能重复')
    // 分区必须落在画布内，否则新建出来第一眼就有一半内容在视野外。
    for (const item of scene.shapes) {
        assert.ok(item.x >= 0 && item.y >= 0, `${item.id} 起点在画布内`)
        assert.ok(item.x + item.width <= scene.width, `${item.id} 不越界右`)
        assert.ok(item.y + item.height <= scene.height, `${item.id} 不越界下`)
    }
})

test('未知或缺失的预设回落空白画面，不抛错', () => {
    for (const value of [undefined, null, '', 'job', 42, {}]) {
        const scene = buildScreenScene(value)
        assert.equal(scene.width, 1440)
        assert.equal(scene.height, 900)
        assert.deepEqual(scene.shapes, [])
        assert.doesNotThrow(() => validateScene(scene, []))
    }
    assert.equal(isScreenPreset('cockpit'), true)
    assert.equal(isScreenPreset('job'), false)
})

test('尺寸查询与预设表一致，未知 id 给空白尺寸', () => {
    for (const preset of SCREEN_PRESETS) {
        assert.deepEqual(screenPresetSize(preset.id), {
            width: preset.width,
            height: preset.height
        })
    }
    assert.deepEqual(screenPresetSize('job'), { width: 1440, height: 900 })
})
