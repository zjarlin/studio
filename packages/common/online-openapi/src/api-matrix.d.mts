export const API_MATRIX_PAGE_SIZE: number
export const API_MATRIX_PAGE_SIZES: number[]

export interface ApiMatrixPage<T> {
  items: T[]
  page: number
  pageCount: number
  total: number
  /** 本页第一条的序号（1 起）；没有数据时为 0。 */
  start: number
  /** 本页最后一条的序号。 */
  end: number
}

export function matrixPage<T>(items: readonly T[], page: number, size?: number): ApiMatrixPage<T>
