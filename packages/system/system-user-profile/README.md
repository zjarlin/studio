# @zjarlin/system-user-profile-ui

系统用户域的个人中心固定路由页。页面装配宿主提供的账号资料状态、资料更新、密码修改和头像读取能力；通用资料编辑器仍复用 `@zjarlin/system-user-ui`。

宿主通过 `@zjarlin/system-user-profile-ui`（包唯一入口）懒加载路由页，不把账号请求或会话状态复制进 Studio 包。
