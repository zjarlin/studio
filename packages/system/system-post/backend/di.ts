import { inject, Single } from '@zjarlin/cordis-ext/frontend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/ui-kit/shared/http'
import type { SystemPageParam } from '@ui-kit/system-services/transport'
import { PostService, type PostVO } from '../shared/index.ts'

@Single(PostService)
export class HttpPostService extends PostService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getPostPage(params: SystemPageParam) {
    return this.request.get<{ list: PostVO[]; total: number }>({ url: '/system/post/page', params })
  }

  getSimplePostList() {
    return this.request.get<PostVO[]>({ url: '/system/post/simple-list' })
  }

  getPost(id: number) {
    return this.request.get<PostVO>({ url: '/system/post/get?id=' + id })
  }

  createPost(data: PostVO) {
    return this.request.post<PostVO>({ url: '/system/post/create', data })
  }

  updatePost(data: PostVO) {
    return this.request.put<number>({ url: '/system/post/update', data })
  }

  deletePost(id: number) {
    return this.request.delete<boolean>({ url: '/system/post/delete?id=' + id })
  }

  deletePostList(ids: number[]) {
    return this.request.delete<boolean>({ url: '/system/post/delete-list', params: { ids: ids.join(',') } })
  }

  exportPost(params: Record<string, unknown>) {
    return this.request.download<Blob>({ url: '/system/post/export-excel', params })
  }
}
