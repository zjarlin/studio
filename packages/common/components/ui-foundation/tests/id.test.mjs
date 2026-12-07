import assert from 'node:assert/strict'
import { test } from 'node:test'
import { toIntText, uniqueIds } from '../frontend/value/id.ts'

test('编号一律转成十进制字符串，不经过 Number', () => {
    assert.equal(toIntText(1), '1')
    assert.equal(toIntText('-88464600172792'), '-88464600172792')
    assert.equal(toIntText('9000000000021'), '9000000000021')
    assert.equal(toIntText(' 42 '), undefined)
    assert.equal(toIntText('9007199254740993'), '9007199254740993')
})

test('非编号值返回 undefined，而不是 0', () => {
    assert.equal(toIntText(null), undefined)
    assert.equal(toIntText(undefined), undefined)
    assert.equal(toIntText(''), undefined)
    assert.equal(toIntText('0'), '0')
    assert.equal(toIntText('runtime-resource:iot_work_order'), undefined)
    assert.equal(toIntText(1.5), undefined)
    assert.equal(toIntText(true), undefined)
})

test('uniqueIds 去重且丢掉空值，顺序按首次出现', () => {
    assert.deepEqual(uniqueIds(['2', 1, '2', null, '', 1, '3']), ['2', '1', '3'])
    assert.deepEqual(uniqueIds(['-88464600172792', '9000000000021']), [
        '-88464600172792',
        '9000000000021'
    ])
})

test('uniqueIds 的空入参与缺省入参都给空数组', () => {
    assert.deepEqual(uniqueIds([]), [])
    assert.deepEqual(uniqueIds(), [])
    assert.deepEqual(uniqueIds(null), [])
})
