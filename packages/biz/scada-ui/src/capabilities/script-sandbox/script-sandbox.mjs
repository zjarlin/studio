// 脚本编辑器的沙箱装配：把当前租户已保存的位号与函数变成脚本可用的对象与函数定义。
// 纯函数，不接触 DOM、网络或解释器内部状态；面板只消费结果。

/**
 * 租户位号 → 脚本对象。位号用标识作为对象名，因此脚本里写 `tank_level.value`
 * 与写 `tank_level` 都能拿到读数；成员按读数字段固定，避免把内部身份暴露给脚本。
 */
export function assetObjects(assets, readings = []) {
  const byId = new Map((Array.isArray(readings) ? readings : []).map((reading) => [reading.id, reading]))
  const objects = {}
  for (const asset of Array.isArray(assets) ? assets : []) {
    if (asset?.kind !== 'VARIABLE') continue
    const reading = byId.get(asset.id)
    const content = asset.content ?? {}
    const engineering = content.engineering ?? {}
    const alarm = content.alarm ?? {}
    objects[asset.code] = {
      code: asset.code,
      name: asset.name,
      value: reading?.value ?? null,
      quality: reading?.quality ?? 'MISSING',
      alarm: reading?.alarm ?? 'NORMAL',
      unit: engineering.unit ?? '',
      decimals: engineering.decimals ?? null,
      rangeMin: engineering.rangeMin ?? null,
      rangeMax: engineering.rangeMax ?? null,
      description: engineering.description ?? '',
      hihi: alarm.hihi ?? null,
      hi: alarm.hi ?? null,
      lo: alarm.lo ?? null,
      lolo: alarm.lolo ?? null,
      sampledAt: reading?.sampledAt ?? null
    }
  }
  return objects
}

/**
 * 租户函数 → 脚本函数定义。参数类型来自函数的参数类型契约，未声明时按 any 处理，
 * 因此脚本里调用租户函数时，参数校验与后台运行期完全一致。
 */
export function assetFunctions(assets) {
  const functions = {}
  for (const asset of Array.isArray(assets) ? assets : []) {
    if (asset?.kind !== 'FUNCTION') continue
    const content = asset.content ?? {}
    const declared = content.paramTypes ?? {}
    functions[asset.code] = {
      category: 'project',
      params: (content.params ?? []).map((name) => ({ name, type: declared[name] ?? 'any' })),
      returns: content.returns ?? 'any',
      body: content.body ?? ''
    }
  }
  return functions
}

/** 面板直接使用的沙箱：位号读数 + 租户函数 + 权限/用户上下文。 */
export function buildSandbox(assets, readings, { permissions = [], user = '', now } = {}) {
  return {
    objects: assetObjects(assets, readings),
    functions: assetFunctions(assets),
    context: {
      permissions,
      user,
      ...(typeof now === 'number' ? { now } : {})
    }
  }
}

/**
 * 补全候选：名称过滤与成员提示都要基于真实沙箱，而不是空对象。
 * 返回的函数项附带签名，界面上能直接看到参数类型与返回类型。
 */
export function completions(prefix, sandbox) {
  const text = String(prefix ?? '').toLowerCase()
  const result = []
  const seen = new Set()
  const push = (name, kind, signature) => {
    if (!name || seen.has(name)) return
    if (text && !name.toLowerCase().startsWith(text)) return
    seen.add(name)
    result.push({ name, kind, ...(signature ? { signature } : {}) })
  }
  for (const name of Object.keys(sandbox?.objects ?? {})) push(name, 'object')
  for (const [name, definition] of Object.entries(sandbox?.functions ?? {})) {
    push(name, 'function', signatureOf(name, definition))
  }
  return result
}

/** 函数签名文本：`Scale(x: number, tag: string): number`，供界面与补全共用。 */
export function signatureOf(name, definition) {
  const params = (definition?.params ?? [])
    .map((param) => `${param.name}: ${param.type ?? 'any'}${param.optional ? '?' : ''}`)
    .join(', ')
  return `${name}(${params}): ${definition?.returns ?? 'any'}`
}
