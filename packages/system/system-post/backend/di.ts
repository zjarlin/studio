import { Single } from '@zjarlin/cordis-ext/frontend'
import request from '@ui-kit/http'
import type { SystemPageParam } from '@ui-kit/system-services/transport'
import { PostService, type PostVO } from '../shared/index.ts'

@Single(PostService)
export class HttpPostService extends PostService {
  getPostPage(params: SystemPageParam) {
    return request.get<{ list: PostVO[]; total: number }>({ url: '/system/post/page', params })
  }

  getSimplePostList() {
    return request.get<PostVO[]>({ url: '/system/post/simple-list' })
  }

  getPost(id: number) {
    return request.get<PostVO>({ url: '/system/post/get?id=' + id })
  }

  createPost(data: PostVO) {
    return request.post<PostVO>({ url: '/system/post/create', data })
  }

  updatePost(data: PostVO) {
    return request.put<number>({ url: '/system/post/update', data })
  }

  deletePost(id: number) {
    return request.delete<boolean>({ url: '/system/post/delete?id=' + id })
  }

  deletePostList(ids: number[]) {
    return request.delete<boolean>({ url: '/system/post/delete-list', params: { ids: ids.join(',') } })
  }

  exportPost(params: Record<string, unknown>) {
    return request.download<Blob>({ url: '/system/post/export-excel', params })
  }
}
