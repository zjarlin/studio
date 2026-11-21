import { Container, decoratedProviderModule } from '../backend/index.ts'

/** 创建一个只收集已显式 import 的装饰器 provider 的容器。 */
export function createDecoratedContainer(): Container {
  const container = new Container()
  container.load(decoratedProviderModule())
  return container
}
