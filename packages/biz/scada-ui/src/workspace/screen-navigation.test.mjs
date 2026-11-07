import assert from 'node:assert/strict'
import test from 'node:test'
import { openDrawingScreen } from './screen-navigation.mjs'

test('画面动作按视图或资产标识复用工作台运行态跳转', async () => {
  const views = [
    { id: 'view-a', assetId: 'screen-a' },
    { id: 'view-b', assetId: 'screen-b' }
  ]
  const changes = []
  const missing = []
  const changeEditor = async (id, mode) => changes.push([id, mode])

  assert.equal(await openDrawingScreen(views, 'screen-b', changeEditor, (key) => missing.push(key)), true)
  assert.equal(await openDrawingScreen(views, 'view-a', changeEditor, (key) => missing.push(key)), true)
  assert.deepEqual(changes, [['view-b', 'run'], ['view-a', 'run']])
  assert.deepEqual(missing, [])

  assert.equal(await openDrawingScreen(views, 'missing', changeEditor, (key) => missing.push(key)), false)
  assert.deepEqual(missing, ['missing'])
  assert.equal(changes.length, 2)
})
