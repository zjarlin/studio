import assert from 'node:assert/strict'
import test from 'node:test'
import { PROCESS_KINDS, PROCESS_STATES, createProcessModel, validateTopology } from './process-model.mjs'

// 白皮书 §5.2.2 多进程/多线程：六个独立进程，各进程多线程，故障互不影响。

test('进程种类覆盖 IDE、数据库、采集、客户端、网络服务器与对外接口', () => {
  assert.deepEqual(Object.values(PROCESS_KINDS).sort(), ['CLIENT', 'COLLECTION', 'DATABASE', 'EXTERNAL', 'IDE', 'NETWORK'])
})

test('启动进程获得独立地址空间与线程池', () => {
  const model = createProcessModel()
  const database = model.start(PROCESS_KINDS.DATABASE, 4)
  const collection = model.start(PROCESS_KINDS.COLLECTION, 2)
  assert.equal(database.addressSpace, 'as:database')
  assert.equal(collection.addressSpace, 'as:collection')
  assert.notEqual(database.addressSpace, collection.addressSpace)
  assert.equal(database.threads.length, 4)
  assert.equal(database.state, PROCESS_STATES.RUNNING)
})

test('启动校验进程类型、线程数，且不允许重复启动', () => {
  const model = createProcessModel()
  assert.throws(() => model.start('NOPE'), /未知进程类型/)
  assert.throws(() => model.start(PROCESS_KINDS.IDE, 0), /线程数必须是正整数/)
  model.start(PROCESS_KINDS.IDE)
  assert.throws(() => model.start(PROCESS_KINDS.IDE), /进程已启动/)
})

test('线程级故障在进程内隔离：其余线程继续服务，进程降级', () => {
  const model = createProcessModel()
  model.start(PROCESS_KINDS.COLLECTION, 2)
  const result = model.threadFault(PROCESS_KINDS.COLLECTION, 'COLLECTION#0')
  assert.equal(result.isolated, true)
  assert.equal(result.process.state, PROCESS_STATES.DEGRADED)
  // 另一线程仍可接任务
  const dispatch = model.dispatch(PROCESS_KINDS.COLLECTION)
  assert.equal(dispatch.accepted, true)
  assert.equal(dispatch.threadId, 'COLLECTION#1')
})

test('线程全部故障时进程崩溃', () => {
  const model = createProcessModel()
  model.start(PROCESS_KINDS.CLIENT, 1)
  const result = model.threadFault(PROCESS_KINDS.CLIENT, 'CLIENT#0')
  assert.equal(result.process.state, PROCESS_STATES.CRASHED)
})

test('进程级故障被地址空间隔离，其它进程不受影响', () => {
  const model = createProcessModel()
  model.start(PROCESS_KINDS.DATABASE, 2)
  model.start(PROCESS_KINDS.NETWORK, 2)
  model.start(PROCESS_KINDS.EXTERNAL, 1)
  const result = model.processFault(PROCESS_KINDS.DATABASE)
  assert.equal(result.isolated, true)
  assert.deepEqual(result.affected, [PROCESS_KINDS.DATABASE])
  // 其它进程仍可用
  assert.deepEqual(model.available().sort(), [PROCESS_KINDS.EXTERNAL, PROCESS_KINDS.NETWORK])
})

test('监督重启崩溃进程，超过上限则判定持续故障', () => {
  const model = createProcessModel({ maxRestarts: 2 })
  model.start(PROCESS_KINDS.NETWORK, 1)
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    model.processFault(PROCESS_KINDS.NETWORK)
    const result = model.supervise(PROCESS_KINDS.NETWORK)
    assert.equal(result.restarted, true)
    assert.equal(result.process.restarts, attempt)
  }
  // 第三次崩溃：已达上限，不再重启
  model.processFault(PROCESS_KINDS.NETWORK)
  const giveUp = model.supervise(PROCESS_KINDS.NETWORK)
  assert.equal(giveUp.restarted, false)
  assert.match(giveUp.reason, /重启次数已达上限/)
  assert.equal(giveUp.process.state, PROCESS_STATES.CRASHED)
})

test('监督对未崩溃进程不做处理', () => {
  const model = createProcessModel()
  model.start(PROCESS_KINDS.IDE, 1)
  assert.equal(model.supervise(PROCESS_KINDS.IDE).restarted, false)
})

test('任务按最空闲线程分配并释放：进程内多线程并行', () => {
  const model = createProcessModel()
  model.start(PROCESS_KINDS.COLLECTION, 2)
  const first = model.dispatch(PROCESS_KINDS.COLLECTION, 'poll-1')
  const second = model.dispatch(PROCESS_KINDS.COLLECTION, 'poll-2')
  assert.notEqual(first.threadId, second.threadId)
  // 两个线程都忙，第三个任务被拒。
  assert.equal(model.dispatch(PROCESS_KINDS.COLLECTION).accepted, false)
  // 释放一个线程后可再分配。
  model.release(PROCESS_KINDS.COLLECTION, first.threadId)
  assert.equal(model.dispatch(PROCESS_KINDS.COLLECTION).accepted, true)
})

test('崩溃或停止的进程不再接任务', () => {
  const model = createProcessModel()
  model.start(PROCESS_KINDS.CLIENT, 1)
  model.stop(PROCESS_KINDS.CLIENT)
  assert.equal(model.dispatch(PROCESS_KINDS.CLIENT).accepted, false)
  model.start(PROCESS_KINDS.EXTERNAL, 1)
  model.processFault(PROCESS_KINDS.EXTERNAL)
  assert.equal(model.dispatch(PROCESS_KINDS.EXTERNAL).accepted, false)
})

test('未启动进程的操作报错', () => {
  const model = createProcessModel()
  assert.throws(() => model.dispatch(PROCESS_KINDS.IDE), /进程未启动/)
  assert.throws(() => model.stop('NOPE'), /未知进程类型/)
})

test('事件流记录启动、故障、重启与分派', () => {
  const model = createProcessModel()
  model.start(PROCESS_KINDS.DATABASE, 1)
  model.processFault(PROCESS_KINDS.DATABASE)
  model.supervise(PROCESS_KINDS.DATABASE)
  model.dispatch(PROCESS_KINDS.DATABASE, 'x')
  const types = model.events().map((event) => event.type)
  assert.deepEqual(types, ['START', 'PROCESS_FAULT', 'RESTART', 'DISPATCH'])
})

test('validateTopology 校验功能单一、线程数合法且地址空间唯一', () => {
  assert.equal(
    validateTopology([
      { kind: PROCESS_KINDS.DATABASE, threads: 4 },
      { kind: PROCESS_KINDS.COLLECTION, threads: 2 },
      { kind: PROCESS_KINDS.NETWORK, threads: 2 }
    ]),
    true
  )
  assert.throws(() => validateTopology([{ kind: PROCESS_KINDS.IDE, threads: 0 }]), /线程数非法/)
  assert.throws(() => validateTopology([{ kind: 'NOPE' }]), /未知进程类型/)
  assert.throws(
    () =>
      validateTopology([
        { kind: PROCESS_KINDS.DATABASE, addressSpace: 'shared' },
        { kind: PROCESS_KINDS.COLLECTION, addressSpace: 'shared' }
      ]),
    /地址空间重复/
  )
})

test('综合场景：六进程启动，单进程崩溃不影响其余，重启后恢复', () => {
  const model = createProcessModel({ maxRestarts: 3 })
  for (const [kind, threads] of [
    [PROCESS_KINDS.IDE, 1],
    [PROCESS_KINDS.DATABASE, 4],
    [PROCESS_KINDS.COLLECTION, 2],
    [PROCESS_KINDS.CLIENT, 2],
    [PROCESS_KINDS.NETWORK, 2],
    [PROCESS_KINDS.EXTERNAL, 2]
  ]) {
    model.start(kind, threads)
  }
  assert.equal(model.available().length, 6)
  // 采集进程崩溃，其余五个仍在服务。
  const fault = model.processFault(PROCESS_KINDS.COLLECTION)
  assert.equal(fault.isolated, true)
  assert.equal(model.available().length, 5)
  // 监督重启后恢复为六个。
  const restart = model.supervise(PROCESS_KINDS.COLLECTION)
  assert.equal(restart.restarted, true)
  assert.equal(model.available().length, 6)
  assert.equal(model.status().length, 6)
})
