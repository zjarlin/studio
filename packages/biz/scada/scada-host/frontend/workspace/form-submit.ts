// 表单图元提交的宿主侧接线：解析、能力判定与错误边界都收在一处，
// 编辑器（ProjectWorkspace）与发布页面（PublishedPage）共用同一条链路。
import { canvasWorkspaceCapabilities, type FormSubmitPayload } from './capabilities'

type DrawingRequestPayload = {
  viewId?: string
  action?: unknown
  request?: { nodeId?: unknown; params?: Record<string, unknown> }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/**
 * 从 ProjectDrawing 的 `@request` 载荷里取出表单提交。
 * 不是 `form-submit`、或缺少图元 id 时返回 undefined——这两种情况都不该被当成提交失败。
 */
export function formSubmitPayload(
  payload: unknown,
  viewId: string
): FormSubmitPayload | undefined {
  const request = payload as DrawingRequestPayload | undefined
  if (String(request?.action ?? '') !== 'form-submit') return undefined
  const nodeId = String(request?.request?.nodeId ?? '')
  if (!nodeId) return undefined
  const params = request?.request?.params ?? {}
  // 值表缺失按空表单处理：提交事件本身仍然成立，宿主据此可以给出「必填未填」之类的业务反馈。
  const values = isRecord(params.values) ? params.values : {}
  return { viewId: request?.viewId ?? viewId, nodeId, values, params }
}

/**
 * 交给宿主注入的 `capabilities.formSubmit`。
 * 返回 false 表示宿主没声明提交能力——调用方必须给出可见提示，不能静默吞掉。
 */
export async function dispatchFormSubmit(payload: FormSubmitPayload): Promise<boolean> {
  const submit = canvasWorkspaceCapabilities().formSubmit
  if (!submit) return false
  await submit(payload)
  return true
}
