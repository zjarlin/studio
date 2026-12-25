# Backtop

回到顶部。把无头 `UiBacktop` 绑到应用壳自己的滚动容器，宿主不用在每个页面重算 `target`。

```vue
<Backtop />
```

应用壳把内容区放在滚动容器里，`window` 往往不滚。本组件按设计系统命名空间生成滚动目标，
按钮外观与滚动监听由当前 UI 皮肤提供；换皮肤时不需要改页面。

## 形态

![Backtop](./docs/backtop.png)
