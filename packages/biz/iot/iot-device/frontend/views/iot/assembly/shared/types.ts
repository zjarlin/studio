// 装配切片的类型入口：定义在包级 `shared/index.ts`，这里只做再导出。
//
// 为什么保留这一层：切片内部有几十处相对导入，把它们全改成 `../../../shared`
// 只会制造一次大范围无意义 diff；类型的事实来源仍然是包级 shared 那一份。
export * from '../../../../../shared/assembly.ts'
