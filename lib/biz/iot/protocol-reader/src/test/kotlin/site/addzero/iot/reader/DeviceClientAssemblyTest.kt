package site.addzero.iot.reader

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.assertThrows
import site.addzero.iot.device.DeviceConnection
import site.addzero.iot.tunnel.TunneledDeviceClient

/**
 * 装配链回归：`ssh.*` 参数只有在最外层是隧道时才被解释。
 *
 * 曾经把 `InstalledDeviceClient` 直接注册成 `@Single DeviceClient`，宿主拿到的裸驱动会把
 * `ssh.host` 当作未知参数忽略（生产日志可见），隧道功能因此整体失效且没有任何报错。
 */
class DeviceClientAssemblyTest {
    @Test
    fun `DI client keeps the ssh tunnel wrapper`() {
        assertTrue(DefaultDeviceClient().delegate is TunneledDeviceClient)
    }

    @Test
    fun `tunnel parameters are interpreted on the DI client`() {
        val error = assertThrows<IllegalArgumentException> {
            DefaultDeviceClient().validate(
                DeviceConnection("modbus-tcp:serial:///dev/ttyS0?ssh.host=bastion&ssh.user=iot&ssh.password=x"),
            )
        }
        assertEquals("串口连接不能走 SSH 隧道，请改用串口服务器或 TCP 网关", error.message)
    }
}
