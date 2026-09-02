/*
 * Agent 制品的依赖注入扫描入口，由宿主模块显式 include。
 */
package site.addzero.biz.system.agent.response.configuration

import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module

/** 收集 Agent 公共服务与适配实现。 */
@Module
@Configuration
@ComponentScan("site.addzero.biz.system.agent")
class AgentModule
