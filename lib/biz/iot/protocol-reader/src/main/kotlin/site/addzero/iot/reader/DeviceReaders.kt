package site.addzero.iot.reader

import site.addzero.iot.polling.DeviceReader

object DeviceReaders {
    fun create(): DeviceReader = IndustrialDeviceReader(DeviceClients.create())
}
