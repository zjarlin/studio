export type RoutePathNode = {
  path: string
  children?: RoutePathNode[]
}

export const joinRoutePath = (parentPath: string, childPath: string): string => {
  const normalizedParent = parentPath.endsWith('/') ? parentPath.slice(0, -1) : parentPath
  const normalizedChild = childPath.startsWith('/') ? childPath : `/${childPath}`
  return `${normalizedParent}${normalizedChild}`
}

export const getFirstLeafRoutePath = (
  parentPath: string,
  children?: RoutePathNode[]
): string => {
  if (!children?.length) {
    return parentPath
  }

  const firstChild = children[0]
  const childPath = joinRoutePath(parentPath, firstChild.path)
  return getFirstLeafRoutePath(childPath, firstChild.children)
}
