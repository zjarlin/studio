/** 单张错误页的插图与文案。`type` 只允许 403 / 404 / 500。 */
export interface ErrorMap {
  url: string
  message: string
  buttonText: string
}

export type ErrorType = '403' | '404' | '500'
