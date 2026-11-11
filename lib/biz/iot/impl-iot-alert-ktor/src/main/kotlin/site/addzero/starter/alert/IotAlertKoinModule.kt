package site.addzero.starter.alert

import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module

/** 告警实时推送的装配入口：广播器、WebSocket Controller 与连接策略。 */
@Module
@Configuration
@ComponentScan("site.addzero.starter.alert")
class IotAlertKoinModule
