# Industrial protocol reader

Apache PLC4X adapters behind `DeviceReader`. Driver discovery and address validation work offline. Each grouped poll opens a bounded connection and releases it on success, failure or cancellation. No writes are performed. Connection reuse can later be implemented behind the same SPI.
