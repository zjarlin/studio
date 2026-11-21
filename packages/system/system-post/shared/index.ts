import type { SystemPageParam } from '@ui-kit/system-services/transport'

export interface PostVO {
  id?: number
  name: string
  code: string
  sort: number
  status: number
  remark: string
  createTime?: Date
}

export abstract class PostService {
  abstract getPostPage(params: SystemPageParam): Promise<{ list: PostVO[]; total: number }>
  abstract getSimplePostList(): Promise<PostVO[]>
  abstract getPost(id: number): Promise<PostVO>
  abstract createPost(data: PostVO): Promise<PostVO>
  abstract updatePost(data: PostVO): Promise<number>
  abstract deletePost(id: number): Promise<boolean>
  abstract deletePostList(ids: number[]): Promise<boolean>
  abstract exportPost(params: Record<string, unknown>): Promise<Blob>
}
