import { describe, expect, it } from 'vitest'
import type { RelationCommand } from '@generated/openapi/models'

import { applyRelationCode, applyRelationType, ownsJoinColumn } from './relation-rules'

describe('relation rules', () => {
  it('keeps a conventional join column aligned with the relation code', () => {
    expect(applyRelationCode(relation(), 'customerAccount')).toMatchObject({
      relationCode: 'customerAccount',
      joinColumn: 'customer_account_id',
    })
    expect(applyRelationCode({ ...relation(), joinColumn: 'owner_fk' }, 'customerAccount').joinColumn).toBe('owner_fk')
  })

  it('clears mappings that do not belong to the selected relation type', () => {
    const manyToMany = applyRelationType({ ...relation(), mappedBy: 'orders', dissociateAction: 'DELETE' }, 'MANY_TO_MANY')
    expect(manyToMany).toMatchObject({ joinColumn: null, mappedBy: null, dissociateAction: 'NONE' })
    expect(ownsJoinColumn(manyToMany)).toBe(false)

    const manyToOne = applyRelationType(manyToMany, 'MANY_TO_ONE')
    expect(manyToOne.joinColumn).toBe('customer_id')
    expect(ownsJoinColumn(manyToOne)).toBe(true)
  })
})

function relation(): RelationCommand {
  return {
    orderNo: 1,
    relationCode: 'customer',
    label: '客户',
    relationType: 'MANY_TO_ONE',
    joinColumn: null,
    dissociateAction: 'NONE',
  }
}
