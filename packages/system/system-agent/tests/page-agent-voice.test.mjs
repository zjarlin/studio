// Page Agent 语音输入控制器单元测试（纯逻辑，不依赖浏览器 / DOM）。
//
// voice.ts 是浏览器 Web Speech API 的薄封装；这里用注入的假识别器钉住状态机、
// 文本聚合、错误映射与会话隔离，避免「迟到回调」把上一轮识别写进新一轮输入框。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createVoiceController,
  isSpeechInputSupported,
  MicrophoneAccessError,
  requestMicrophonePermission,
  voiceInputAvailability,
  mapSpeechError,
  speechLang,
  speechRecognitionConstructor
} from '../frontend/components/page-agent/voice.ts'

class FakeRecognition {
  constructor() {
    this.lang = ''
    this.continuous = false
    this.interimResults = false
    this.onstart = null
    this.onresult = null
    this.onerror = null
    this.onend = null
    this.startCalls = 0
    this.stopCalls = 0
    this.abortCalls = 0
    this.startError = null
    this.stopError = null
  }
  start() {
    this.startCalls++
    if (this.startError) throw this.startError
  }
  stop() {
    this.stopCalls++
    if (this.stopError) throw this.stopError
  }
  abort() {
    this.abortCalls++
  }
  emitResult(resultIndex, results) {
    this.onresult?.({ resultIndex, results })
  }
  emitError(error) {
    this.onerror?.({ error })
  }
  emitEnd() {
    this.onend?.()
  }
}

const resultOf = (transcript, isFinal) => {
  const entry = [{ transcript }]
  entry.isFinal = isFinal
  return entry
}

function setup(locale = 'zh') {
  const recognitions = []
  const snapshots = []
  const errors = []
  const finished = []
  const controller = createVoiceController({
    createRecognition: () => {
      const instance = new FakeRecognition()
      recognitions.push(instance)
      return instance
    },
    onChange: (snapshot) => snapshots.push(snapshot),
    onError: (code) => errors.push(code),
    onFinish: (text) => finished.push(text)
  })
  if (locale) controller.start(locale)
  return { controller, recognitions, snapshots, errors, finished, recognition: recognitions.at(-1) }
}

test('speechLang 只区分中英文，非法值回退 zh-CN', () => {
  assert.equal(speechLang('zh'), 'zh-CN')
  assert.equal(speechLang('zh-CN'), 'zh-CN')
  assert.equal(speechLang('en'), 'en-US')
  assert.equal(speechLang('en-US'), 'en-US')
  assert.equal(speechLang(''), 'zh-CN')
  assert.equal(speechLang('ja'), 'zh-CN')
  assert.equal(speechLang(), 'zh-CN')
})

test('speechRecognitionConstructor 优先 SpeechRecognition，其次 webkitSpeechRecognition', () => {
  class A {}
  class W {}
  assert.equal(speechRecognitionConstructor({ SpeechRecognition: A, webkitSpeechRecognition: W }), A)
  assert.equal(speechRecognitionConstructor({ webkitSpeechRecognition: W }), W)
  assert.equal(speechRecognitionConstructor({}), null)
  assert.equal(speechRecognitionConstructor(null), null)
  assert.equal(speechRecognitionConstructor({ SpeechRecognition: 'not-a-ctor' }), null)
  const media = { getUserMedia: async () => ({ getTracks: () => [] }) }
  assert.equal(voiceInputAvailability({ SpeechRecognition: A, isSecureContext: true, navigator: { mediaDevices: media } }), 'ready')
  assert.equal(voiceInputAvailability({ webkitSpeechRecognition: W, isSecureContext: true, navigator: { mediaDevices: media } }), 'ready')
  assert.equal(voiceInputAvailability({ SpeechRecognition: A }), 'insecure-context')
  assert.equal(voiceInputAvailability({ SpeechRecognition: A, isSecureContext: true }), 'media-unavailable')
  assert.equal(voiceInputAvailability({}), 'unsupported')
  assert.equal(isSpeechInputSupported({ SpeechRecognition: A, isSecureContext: true, navigator: { mediaDevices: media } }), true)
  assert.equal(isSpeechInputSupported({ SpeechRecognition: A }), false)
  assert.equal(isSpeechInputSupported(null), false)
})

test('明文页面不会把 SpeechRecognition 暴露误判为可申请麦克风', async () => {
  class Recognizer {}
  const scope = { SpeechRecognition: Recognizer, isSecureContext: false, navigator: { mediaDevices: {} } }
  assert.equal(voiceInputAvailability(scope), 'insecure-context')
  await assert.rejects(
    () => requestMicrophonePermission(scope),
    (error) => error instanceof MicrophoneAccessError && error.code === 'insecure-context'
  )
})

test('权限申请先打开麦克风并立即释放音轨，再允许语音识别启动', async () => {
  class Recognizer {}
  const calls = []
  const tracks = [{ stop: () => calls.push('track-1-stop') }, { stop: () => calls.push('track-2-stop') }]
  const scope = {
    SpeechRecognition: Recognizer,
    isSecureContext: true,
    navigator: {
      mediaDevices: {
        getUserMedia: async (constraints) => {
          calls.push(constraints)
          return { getTracks: () => tracks }
        }
      }
    }
  }
  await requestMicrophonePermission(scope)
  assert.deepEqual(calls, [{ audio: true }, 'track-1-stop', 'track-2-stop'])
})

test('麦克风拒绝、设备缺失和取消分别映射为可读错误码', async () => {
  class Recognizer {}
  const withFailure = (name) => ({
    SpeechRecognition: Recognizer,
    isSecureContext: true,
    navigator: {
      mediaDevices: {
        getUserMedia: async () => {
          const error = new Error(name)
          error.name = name
          throw error
        }
      }
    }
  })
  await assert.rejects(
    () => requestMicrophonePermission(withFailure('NotAllowedError')),
    (error) => error instanceof MicrophoneAccessError && error.code === 'not-allowed'
  )
  await assert.rejects(
    () => requestMicrophonePermission(withFailure('NotFoundError')),
    (error) => error instanceof MicrophoneAccessError && error.code === 'audio-capture'
  )
  await assert.rejects(
    () => requestMicrophonePermission(withFailure('AbortError')),
    (error) => error instanceof MicrophoneAccessError && error.code === 'aborted'
  )
})

test('start() 配置识别器并使用 continuous + interimResults', () => {
  const { controller, recognition, snapshots } = setup('zh')
  assert.ok(recognition)
  assert.equal(recognition.lang, 'zh-CN')
  assert.equal(recognition.continuous, true)
  assert.equal(recognition.interimResults, true)
  assert.equal(recognition.startCalls, 1)
  assert.equal(controller.getSnapshot().state, 'listening')
  assert.equal(snapshots.at(-1).state, 'listening')
})

test('重复 start() 只启动一次并返回 false', () => {
  const { controller, recognition } = setup('zh')
  assert.equal(controller.start('zh'), false)
  assert.equal(recognition.startCalls, 1)
  assert.equal(controller.getSnapshot().state, 'listening')
})

test('interim/final 聚合：按 index 排序、final 覆盖同 index、中文不加空格', () => {
  const { recognition, snapshots } = setup('zh')
  // Web Speech API 的 results 是累计列表：每次事件携带全部结果 + resultIndex。
  recognition.emitResult(0, [resultOf('第一', false)])
  let snapshot = snapshots.at(-1)
  assert.equal(snapshot.interimText, '第一')
  assert.equal(snapshot.finalText, '')

  recognition.emitResult(1, [resultOf('第一', false), resultOf('第二', true)])
  snapshot = snapshots.at(-1)
  assert.equal(snapshot.finalText, '第二')
  assert.equal(snapshot.interimText, '第一')

  // 同 index 的 final 覆盖之前 interim，旧 interim 不再保留
  recognition.emitResult(0, [resultOf('第一句', true), resultOf('第二', true)])
  snapshot = snapshots.at(-1)
  assert.equal(snapshot.finalText, '第一句第二')
  assert.equal(snapshot.interimText, '')

  // resultIndex 之前的旧结果不重复处理
  recognition.emitResult(1, [resultOf('第一句', true), resultOf('新尾句', false)])
  snapshot = snapshots.at(-1)
  assert.equal(snapshot.finalText, '第一句第二')
  assert.equal(snapshot.interimText, '新尾句')
})

test('英文结果之间插入空格，并去除首尾空白', () => {
  const { recognition, snapshots } = setup('en')
  recognition.emitResult(0, [resultOf(' hello ', true)])
  recognition.emitResult(1, [resultOf(' hello ', true), resultOf(' world ', true)])
  const snapshot = snapshots.at(-1)
  assert.equal(snapshot.finalText, 'hello world')
})

test('stop() 进入 stopping，onend 后回到 idle 并只提交一次', () => {
  const { controller, recognition, snapshots, finished } = setup('zh')
  recognition.emitResult(0, [resultOf('  打开设置  ', true)])
  controller.stop()
  assert.equal(controller.getSnapshot().state, 'stopping')
  assert.equal(recognition.stopCalls, 1)
  recognition.emitEnd()
  assert.equal(controller.getSnapshot().state, 'idle')
  assert.deepEqual(finished, ['打开设置'])
  assert.equal(snapshots.at(-1).finalText, '打开设置')

  // 连续 onend 不重复提交
  recognition.emitEnd()
  assert.deepEqual(finished, ['打开设置'])
})

test('空文本的 onend 不触发 onFinish', () => {
  const { controller, recognition, finished } = setup('zh')
  recognition.emitResult(0, [resultOf('   ', true)])
  controller.stop()
  recognition.emitEnd()
  assert.equal(controller.getSnapshot().state, 'idle')
  assert.deepEqual(finished, [])
})

test('mapSpeechError 映射浏览器错误码', () => {
  assert.equal(mapSpeechError('not-allowed'), 'not-allowed')
  assert.equal(mapSpeechError('service-not-allowed'), 'not-allowed')
  assert.equal(mapSpeechError('no-speech'), 'no-speech')
  assert.equal(mapSpeechError('audio-capture'), 'audio-capture')
  assert.equal(mapSpeechError('network'), 'network')
  assert.equal(mapSpeechError('aborted'), 'aborted')
  assert.equal(mapSpeechError('language-not-supported'), 'unknown')
  assert.equal(mapSpeechError(undefined), 'unknown')
})

test('错误进入 error 状态并回调 onError，不会触发 onFinish', () => {
  const { controller, recognition, errors, finished } = setup('zh')
  recognition.emitResult(0, [resultOf('半句话', true)])
  recognition.emitError('no-speech')
  assert.equal(controller.getSnapshot().state, 'error')
  assert.equal(controller.getSnapshot().error, 'no-speech')
  assert.deepEqual(errors, ['no-speech'])
  assert.deepEqual(finished, [])
  // 出错后迟到的 onresult / onend 都被丢弃
  recognition.emitResult(1, [resultOf('迟到', true)])
  recognition.emitEnd()
  assert.equal(controller.getSnapshot().state, 'error')
  assert.deepEqual(finished, [])
})

test('aborted 错误静默回到 idle、清空文本、不报错也不提交', () => {
  const { controller, recognition, errors, finished } = setup('zh')
  recognition.emitResult(0, [resultOf('会被丢弃', true)])
  recognition.emitError('aborted')
  const snapshot = controller.getSnapshot()
  assert.equal(snapshot.state, 'idle')
  assert.equal(snapshot.finalText, '')
  assert.equal(snapshot.interimText, '')
  assert.deepEqual(errors, [])
  assert.deepEqual(finished, [])
})

test('不支持环境：start() 返回 false，状态 unsupported 并回调 onError', () => {
  const errors = []
  const snapshots = []
  const controller = createVoiceController({
    createRecognition: () => null,
    onChange: (snapshot) => snapshots.push(snapshot),
    onError: (code) => errors.push(code)
  })
  assert.equal(controller.start('zh'), false)
  assert.equal(controller.getSnapshot().state, 'unsupported')
  assert.equal(controller.getSnapshot().error, 'unsupported')
  assert.deepEqual(errors, ['unsupported'])
  assert.equal(snapshots.at(-1).state, 'unsupported')
})

test('识别器 start() 抛错被保护为 unknown 错误，不向调用方抛出', () => {
  const errors = []
  let instance
  const controller = createVoiceController({
    createRecognition: () => {
      instance = new FakeRecognition()
      instance.startError = new Error('boom')
      return instance
    },
    onError: (code) => errors.push(code)
  })
  assert.equal(controller.start('zh'), false)
  assert.equal(controller.getSnapshot().state, 'error')
  assert.equal(controller.getSnapshot().error, 'unknown')
  assert.deepEqual(errors, ['unknown'])
})

test('stop() 抛错同样保护为 unknown 错误', () => {
  const { controller, recognition, errors } = setup('zh')
  recognition.stopError = new Error('boom')
  controller.stop()
  assert.equal(controller.getSnapshot().state, 'error')
  assert.equal(controller.getSnapshot().error, 'unknown')
  assert.deepEqual(errors, ['unknown'])
})

test('abort()/reset() 调用底层 abort、清空文本并丢弃迟到事件', () => {
  const { controller, recognition, finished } = setup('zh')
  const lateOnResult = recognition.onresult
  const lateOnEnd = recognition.onend
  recognition.emitResult(0, [resultOf('草稿', true)])

  controller.abort()
  assert.equal(recognition.abortCalls, 1)
  const snapshot = controller.getSnapshot()
  assert.equal(snapshot.state, 'idle')
  assert.equal(snapshot.finalText, '')
  assert.equal(snapshot.interimText, '')

  // 即使旧识别器回调迟到，也不得改写状态或提交
  lateOnResult?.({ resultIndex: 0, results: [resultOf('迟到', true)] })
  lateOnEnd?.()
  assert.equal(controller.getSnapshot().state, 'idle')
  assert.equal(controller.getSnapshot().finalText, '')
  assert.deepEqual(finished, [])

  // reset 是 abort 的别名
  controller.start('zh')
  const second = recognition
  controller.reset()
  assert.equal(second.abortCalls, 1)
})

test('stopping 状态下 start() 不会重复启动', () => {
  const { controller, recognition } = setup('zh')
  controller.stop()
  assert.equal(controller.getSnapshot().state, 'stopping')
  assert.equal(controller.start('zh'), false)
  assert.equal(recognition.startCalls, 1)
})
