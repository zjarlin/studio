import { z } from 'zod'

export const identityReview = z.object({
  sourceTenant:z.string(), id:z.string(), status:z.number(),
  departments:z.string().array(), posts:z.string().array(),
  roles:z.array(z.object({
    code:z.string(), name:z.string().nullable(), status:z.number(), dataScope:z.number().nullable(),
    departments:z.string().array(), permissions:z.string().array(),
  })),
})
