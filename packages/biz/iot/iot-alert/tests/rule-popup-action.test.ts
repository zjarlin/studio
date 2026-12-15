/**
 * 「WebSocket 弹窗通知」动作的纯逻辑回归：
 * 渲染模板、带上 notifyDelivery 标记、按广播送达数回执状态。
 *
 * 这里直接构造 `RuleEngineService` 并调用动作方法，不引入数据库：
 * 动作分支只依赖 socket holder 与模板渲染，重 SQL 覆盖在其它执行测试里。
 */
import { describe, expect, test } from 'bun:test'
import { RuleEngineService } from '../backend/service/rule-engine-service.ts'
import type { EvaluationContext } from '../backend/service/rule-evaluator.ts'
import type { NotifySocketEvent, NotifySocketPort } from '../backend/service/notify-socket-port.ts'
import type { RuleActionDsl } from '../shared/index.ts'

interface PopupRunner {
  sendPopup(
    action: RuleActionDsl,
    context: EvaluationContext,
    facts: Readonly<Record<string, unknown>>,
    version: { readonly ruleCode: string; readonly name: string },
    tenantId: string | null,
    evaluatedAt: string,
  ): { state: string; message?: string; externalRef?: string | null }
}

function serviceWith(sockets?: NotifySocketPort): PopupRunner {
  return new RuleEngineService(
    undefined as never,
    undefined as never,
    undefined as never,
    undefined as never,
    undefined as never,
    undefined,
    sockets,
  ) as unknown as PopupRunner
}

const context: EvaluationContext = {
  rootObjectId: '2001',
  rootObjectName: '1号反应池',
  facts: {},
  items: [],
  baselineItems: [],
  baselineAvailable: false,
}

const action: RuleActionDsl = {
  id: 'popup',
  action: 'SHOW_POPUP',
  params: {
    level: 'FATAL',
    messageTemplate: '${rootObjectName}温度 ${device.telemetry.temperature}',
  },
}

describe('WebSocket 弹窗动作', () => {
  test('渲染模板并广播 notifyDelivery 帧，回执送达连接数', async () => {
    const sent: NotifySocketEvent[] = []
    const sockets = {
      broadcast: (event: NotifySocketEvent) => {
        sent.push(event)
        return 3
      },
    } as unknown as NotifySocketPort

    const result = await serviceWith(sockets).sendPopup(
      action,
      context,
      { 'device.telemetry.temperature': 95 },
      { ruleCode: 'temp_high', name: '温度过高' },
      '42',
      '2026-12-12T00:00:00.000Z',
    )

    expect(result).toEqual({ state: 'SUCCEEDED', externalRef: 'ws:broadcast:3' })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({
      type: 'iot.fault-alarm.created',
      tenantId: '42',
      payload: {
        notifyDelivery: true,
        popup: true,
        alarmLevel: 5,
        alarmContent: '1号反应池温度 95',
        content: '1号反应池温度 95',
        title: '规则通知',
      },
    })
    expect(sent[0]?.payload.eventId).toBe(
      'rule-popup:temp_high:2001:popup:2026-12-12T00:00:00.000Z',
    )
  })

  test('没有在线订阅者时回执 SKIPPED，不伪造已通知', async () => {
    const sockets = { broadcast: () => 0 } as unknown as NotifySocketPort
    const result = await serviceWith(sockets).sendPopup(
      action,
      context,
      { 'device.telemetry.temperature': 95 },
      { ruleCode: 'temp_high', name: '温度过高' },
      null,
      '2026-12-12T00:00:00.000Z',
    )
    expect(result.state).toBe('SKIPPED')
    expect(result.message).toContain('没有在线')
  })

  test('未装配 Hub（独立采集进程）时回执 NOT_CONFIGURED', async () => {
    const result = await serviceWith(undefined).sendPopup(
      action,
      context,
      {},
      { ruleCode: 'temp_high', name: '温度过高' },
      null,
      '2026-12-12T00:00:00.000Z',
    )
    expect(result.state).toBe('NOT_CONFIGURED')
  })
})
