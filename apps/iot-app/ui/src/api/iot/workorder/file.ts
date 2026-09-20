import request from '@/config/axios'

export interface WorkOrderUploadFileVO {
  id: number
  name: string
  path: string
  url: string
}

export const uploadWorkOrderFile = async (data: FormData) => {
  return await request.upload<IResponse<WorkOrderUploadFileVO>>({
    url: '/infra/file/upload-with-id',
    data
  })
}
