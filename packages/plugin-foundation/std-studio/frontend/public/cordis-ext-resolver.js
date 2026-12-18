const listeners = new Set()
const installations = []
const empty = { getAll: () => [] }

export function activeResolver() {
  return installations.at(-1)?.resolver ?? empty
}

export function hasActiveResolver() {
  return installations.length > 0
}

export function subscribeResolverChange(listener) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function notifyResolverChange() {
  for (const listener of [...listeners]) listener()
}

export function installServiceResolver(resolver) {
  const entry = { resolver }
  installations.push(entry)
  notifyResolverChange()
  return () => {
    const index = installations.indexOf(entry)
    if (index < 0) return
    installations.splice(index, 1)
    if (index === installations.length) notifyResolverChange()
  }
}

export function createStaticResolver(bindings) {
  const table = new Map(bindings)
  return { getAll: (token) => table.has(token) ? [table.get(token)] : [] }
}

export function getServiceOptional(token, resolver = activeResolver()) {
  const services = resolver.getAll(token)
  if (services.length > 1) throw new Error(`服务 ${String(token)} 存在多个绑定，无法解析唯一实现`)
  return services[0]
}

export function resolveRequiredService(token, resolver = activeResolver()) {
  const service = getServiceOptional(token, resolver)
  if (service === undefined) throw new Error(`未装配服务：${String(token)}`)
  return service
}

export function onResolverChange(refresh) {
  refresh()
  return subscribeResolverChange(refresh)
}

export const di = {
  get(token, options) {
    const value = getServiceOptional(token)
    if (value === undefined && options?.optional !== true) throw new Error(`未装配服务：${String(token)}`)
    return value
  },
  getAll(token) {
    return activeResolver().getAll(token)
  },
}
