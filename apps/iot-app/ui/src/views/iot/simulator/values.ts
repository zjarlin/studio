import type { SimulatorPoint } from './types'
export function valueSchema(point: SimulatorPoint): Record<string, unknown> | undefined {
  if (Array.isArray(point.value) || /\[\d+\]$/.test(point.address)) return undefined
  const kind = (point.dataType || point.address.split(':').at(-1) || '').toUpperCase()
  if (['BOOL','BOOLEAN'].includes(kind)) return { type: 'boolean' }
  if (['STRING','CHAR'].includes(kind)) return { type: 'string' }
  if (['REAL','LREAL','FLOAT','DOUBLE'].includes(kind)) return { type: 'number' }
  if (kind) return { type: 'integer' }
  return undefined
}
export const showValue = (value: unknown) => value === undefined ? '—' : typeof value === 'string' ? value : JSON.stringify(value)
