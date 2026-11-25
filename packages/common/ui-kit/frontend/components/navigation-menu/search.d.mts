import type { NavigationItem, NavigationSearchEntry } from './types'

export function createNavigationSearchEntries(
  items: NavigationItem[],
  ancestors?: string[]
): NavigationSearchEntry[]
export function filterNavigationEntries(
  entries: NavigationSearchEntry[],
  query: string
): NavigationSearchEntry[]
