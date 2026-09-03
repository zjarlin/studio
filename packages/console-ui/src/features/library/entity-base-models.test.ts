import { describe, expect, it } from 'vitest'

import { toggleBaseModelSelection } from './entity-base-models'

describe('entity base models', () => {
  it('removes component models when selecting their aggregate', () => {
    expect(toggleBaseModelSelection(['SNOWFLAKE_ID', 'CREATE_TIME', 'TENANT'], 'BASE_ENTITY', true))
      .toEqual(['TENANT', 'BASE_ENTITY'])
    expect(toggleBaseModelSelection(['BASE_ENTITY', 'NAMESPACE'], 'NODE', true)).toEqual(['NODE'])
  })

  it('keeps logical deletion strategies mutually exclusive', () => {
    expect(toggleBaseModelSelection(['DELETED'], 'DELETED_TIME', true)).toEqual(['DELETED_TIME'])
  })
})
