export interface DesignerPageRoute {
  path?: string
  name?: string | symbol | null
}

export function isDesignerPage(route: DesignerPageRoute | null | undefined): boolean
