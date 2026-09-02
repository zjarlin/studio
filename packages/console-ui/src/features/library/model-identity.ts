import type { ModelCommand } from '@generated/openapi/models'

export function databaseIdentifierToPascalCase(value: string): string {
  return value
    .trim()
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .flatMap((part) => part.match(/[A-Z]+(?=[A-Z][a-z]|\d|$)|[A-Z]?[a-z]+|\d+/g) ?? [])
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1).toLowerCase()}`)
    .join('')
}

export function applyModelTableName(model: ModelCommand, tableName: string): ModelCommand {
  const previousDefaultCode = toResourceCode(databaseIdentifierToPascalCase(model.tableName))
  const className = databaseIdentifierToPascalCase(tableName)
  const identityFollowsTable = model.id == null && (!model.modelCode || model.modelCode === previousDefaultCode)
  const modelCode = identityFollowsTable ? toResourceCode(className) : model.modelCode
  const route = model.routeConfig

  return {
    ...model,
    tableName,
    className,
    modelCode,
    routeConfig: route ? {
      ...route,
      className,
      modelCode,
      qualifiedName: modelEntityQualifiedName(model, className),
      path: identityFollowsTable && (!route.path || route.path === modelRoutePath(previousDefaultCode))
        ? modelRoutePath(modelCode)
        : route.path,
    } : route,
  }
}

export function modelEntityQualifiedName(model: Pick<ModelCommand, 'packageName' | 'className'>, className = model.className): string {
  return [model.packageName, 'generated', 'entity', className].filter(Boolean).join('.')
}

function toResourceCode(className: string): string {
  return className ? `${className.charAt(0).toLowerCase()}${className.slice(1)}` : ''
}

export function modelRoutePath(modelCode: string): string {
  const path = modelCode
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase()
  return path ? `/${path}` : ''
}
