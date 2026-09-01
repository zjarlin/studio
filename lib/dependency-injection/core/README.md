# 泛型依赖解析

提供 JVM 泛型继承链解析，以及从根依赖容器中按原始类型和任意数量顶层泛型实参唯一获取实例的能力。

```kotlin
val bean = koin.getGenericBean(A::class, B::class, C::class)
```

类型实参按 JVM 擦除后的 `KClass` 匹配；主注册类型已擦除时会检查实际实例的实现类型。默认只匹配未命名 Bean，也可通过命名参数传入 `qualifier`。缺失、未具体化或存在多个匹配时会直接报错。
