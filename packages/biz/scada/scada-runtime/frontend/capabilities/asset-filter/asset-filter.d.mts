import type { ScadaResource } from '@scada-host/workspace/desktop';

export function queryTokens(query: unknown): string[]
export function filterAssets(assets: ScadaResource[], query: unknown): ScadaResource[]
export const ASSET_SORTS: string[]
export function sortAssets(
    assets: ScadaResource[],
    sort: string,
    readings?: { id: string; value?: unknown }[]
): ScadaResource[]
export function visibleAssets(
    assets: ScadaResource[],
    options?: { query?: string; sort?: string; readings?: { id: string; value?: unknown }[] }
): ScadaResource[]
