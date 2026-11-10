// 巡检计划表单 -> 接口载荷的收敛逻辑。
//
// 后端 iot_patrol_plan.handler_id 是单个 BIGINT（处理人用户编号），不是角色列表；
// 历史上表单把它绑成多选角色，提交 ["2"] 会让 Jackson 反序列化 Long 失败，
// 这里统一收敛为单个用户编号，并回填冗余的处理人姓名/电话。

/** 把单选/多选/空串/字符串编号统一收敛成单个用户编号。 */
export function normalizeHandlerId(value) {
  const candidates = Array.isArray(value) ? value : [value]
  for (let index = candidates.length - 1; index >= 0; index -= 1) {
    const candidate = candidates[index]
    if (candidate === undefined || candidate === null || candidate === '') continue
    const numeric = Number(candidate)
    if (Number.isFinite(numeric) && numeric > 0) return numeric
  }
  return undefined
}

/** 在用户列表里按编号查找，用于同步处理人姓名与电话。 */
export function findHandler(userList, handlerId) {
  const normalized = normalizeHandlerId(handlerId)
  if (normalized === undefined) return undefined
  return (userList || []).find((user) => Number(user.id) === normalized)
}

/** 组装提交载荷：handlerId 始终保持单值，姓名/电话随处理人同步。 */
export function buildPlanPayload(form, userList) {
  const handlerId = normalizeHandlerId(form.handlerId)
  const handler = findHandler(userList, handlerId)
  return {
    ...form,
    handlerId,
    handlerName: resolveHandlerField(handlerId, handler, handler ? handler.nickname || handler.username : undefined, form.handlerName),
    handlerMobile: resolveHandlerField(handlerId, handler, handler ? handler.mobile : undefined, form.handlerMobile)
  }
}

/** 有处理人时以用户资料为准；清空处理人时同步清空冗余字段；用户列表缺失时保留原值。 */
function resolveHandlerField(handlerId, handler, userValue, formValue) {
  if (handlerId === undefined) return undefined
  if (handler) return closeValue(userValue)
  return closeValue(formValue)
}

function closeValue(value) {
  if (value === undefined || value === null) return undefined
  const text = String(value).trim()
  return text === '' ? undefined : text
}
