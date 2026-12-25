import { defineComponent, onMounted, ref, useAttrs } from 'vue'
import { UiCheckbox, UiCheckboxGroup, UiOption, UiRadio, UiRadioGroup, UiSelect } from '@zjarlin/ui-overlay'
// 请求实现从容器取 `HOST_REQUEST_CLIENT`，**不要** import `@zjarlin/http/client`：
// 那个入口是「模块级单例 + 自己的 axios 实例」，与本包其余端口（`@zjarlin/ui-ports/host/*`）的
// 解析路径不同源。两套入口的后果是「页面到底拿到哪个 client」有两个真相源：
// 宿主要替换传输时，改容器对这里是不可见的，症状只在某几个下拉框上出现。
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import { getServiceOptional } from '@zjarlin/cordis-ext/resolver'
import { isEmpty } from '@zjarlin/ui-foundation/value/is'
import { jsonParse } from '@zjarlin/ui-foundation/value/json'
import type { ApiSelectProps } from './types'

/**
 * form-create 接口下拉字段工厂。
 *
 * 选项从接口读取，宿主只需要在安装 form-create 时注册一次；表单只是消费方，
 * 因此实现放在 ui-kit，任何应用的规则都能用同一份字段。
 */
export const useApiSelect = (option: ApiSelectProps) => {
  return defineComponent({
    name: option.name,
    props: {
      // 选项标签
      labelField: {
        type: String,
        default: () => option.labelField ?? 'label'
      },
      // 选项的值
      valueField: {
        type: String,
        default: () => option.valueField ?? 'value'
      },
      // api 接口
      url: {
        type: String,
        default: () => option.url ?? ''
      },
      // 请求类型
      method: {
        type: String,
        default: 'GET'
      },
      // 选项解析函数
      parseFunc: {
        type: String,
        default: ''
      },
      // 请求参数
      data: {
        type: String,
        default: ''
      },
      // 选择器类型，下拉框 select、多选框 checkbox、单选框 radio
      selectType: {
        type: String,
        default: 'select'
      },
      // 是否多选
      multiple: {
        type: Boolean,
        default: false
      },
      // 是否远程搜索
      remote: {
        type: Boolean,
        default: false
      },
      // 远程搜索时携带的参数
      remoteField: {
        type: String,
        default: 'label'
      }
    },
    setup(props) {
      const attrs = useAttrs()
      // 每次调用都重新解析、不缓存：宿主可能在启动后替换传输（换 apiBase、预览态换内存桩）。
      const transport = (): RequestClient => {
        const client = getServiceOptional(HOST_REQUEST_CLIENT)
        if (!client) {
          throw new Error('[form-create] 接口下拉需要宿主绑定 HOST_REQUEST_CLIENT')
        }
        return client
      }
      const options = ref<any[]>([]) // 下拉数据
      const loading = ref(false) // 是否正在从远程获取数据
      const queryParam = ref<any>() // 当前输入的值
      const getOptions = async () => {
        options.value = []
        // 接口选择器
        if (isEmpty(props.url)) {
          return
        }

        switch (props.method) {
          case 'GET': {
            let url: string = props.url
            if (props.remote) {
              if (queryParam.value != undefined) {
                if (url.includes('?')) {
                  url = `${url}&${props.remoteField}=${queryParam.value}`
                } else {
                  url = `${url}?${props.remoteField}=${queryParam.value}`
                }
              }
            }
            parseOptions(await transport().get({ url }))
            break
          }
          case 'POST': {
            const data: any = jsonParse(props.data)
            if (props.remote) {
              data[props.remoteField] = queryParam.value
            }
            parseOptions(await transport().post({ url: props.url, data }))
            break
          }
        }
      }

      function parseOptions(data: any) {
        // 情况一：如果有自定义解析函数优先使用自定义解析
        if (!isEmpty(props.parseFunc)) {
          options.value = parseFunc()?.(data)
          return
        }
        // 情况二：返回的直接是一个列表
        if (Array.isArray(data)) {
          parseOptions0(data)
          return
        }
        // 情况二：返回的是分页数据,尝试读取 list
        data = data?.list
        if (!!data && Array.isArray(data)) {
          parseOptions0(data)
          return
        }
        // 情况三：不是 yudao-vue-pro 标准返回
        console.warn(`接口[${props.url}] 返回结果不是 yudao-vue-pro 标准返回建议采用自定义解析函数处理`)
      }

      function parseOptions0(data: any[]) {
        if (Array.isArray(data)) {
          options.value = data.map((item: any) => ({
            label: parseExpression(item, props.labelField),
            value: parseExpression(item, props.valueField)
          }))
          return
        }
        console.warn(`接口[${props.url}] 返回结果不是一个数组`)
      }

      function parseFunc() {
        let parse: any = null
        if (!!props.parseFunc) {
          // 解析字符串函数
          parse = new Function(`return ${props.parseFunc}`)()
        }
        return parse
      }

      function parseExpression(data: any, template: string) {
        // 检测是否使用了表达式
        if (template.indexOf('${') === -1) {
          return data[template]
        }
        // 正则表达式匹配模板字符串中的 ${...}
        const pattern = /\$\{([^}]*)}/g
        // 使用replace函数配合正则表达式和回调函数来进行替换
        return template.replace(pattern, (_, expr) => {
          // expr 是匹配到的 ${} 内的表达式（这里是属性名），从 data 中获取对应的值
          const result = data[expr.trim()] // 去除前后空白，以防用户输入带空格的属性名
          if (!result) {
            console.warn(
              `接口选择器选项模版[${template}][${expr.trim()}] 解析值失败结果为[${result}], 请检查属性名称是否存在于接口返回值中,存在则忽略此条！！！`
            )
          }
          return result
        })
      }

      const remoteMethod = async (query: any) => {
        if (!query) {
          return
        }
        loading.value = true
        try {
          queryParam.value = query
          await getOptions()
        } finally {
          loading.value = false
        }
      }

      onMounted(async () => {
        await getOptions()
      })

      const buildSelect = () => {
        if (props.multiple) {
          // fix：多写此步是为了解决 multiple 属性问题
          return (
            <UiSelect
              style={{ width: '100%' }}
              multiple
              loading={loading.value}
              {...attrs}
              remote={props.remote}
              {...(props.remote && { remoteMethod: remoteMethod })}
            >
              {options.value.map((item, index) => (
                <UiOption key={index} label={item.label} value={item.value} />
              ))}
            </UiSelect>
          )
        }
        return (
          <UiSelect
            style={{ width: '100%' }}
            loading={loading.value}
            {...attrs}
            remote={props.remote}
            {...(props.remote && { remoteMethod: remoteMethod })}
          >
            {options.value.map((item, index) => (
              <UiOption key={index} label={item.label} value={item.value} />
            ))}
          </UiSelect>
        )
      }
      const buildCheckbox = () => {
        if (isEmpty(options.value)) {
          options.value = [
            { label: '选项1', value: '选项1' },
            { label: '选项2', value: '选项2' }
          ]
        }
        return (
          <UiCheckboxGroup style={{ width: '100%' }} {...attrs}>
            {options.value.map((item, index) => (
              <UiCheckbox key={index} label={item.label} value={item.value} />
            ))}
          </UiCheckboxGroup>
        )
      }
      const buildRadio = () => {
        if (isEmpty(options.value)) {
          options.value = [
            { label: '选项1', value: '选项1' },
            { label: '选项2', value: '选项2' }
          ]
        }
        return (
          <UiRadioGroup style={{ width: '100%' }} {...attrs}>
            {options.value.map((item, index) => (
              <UiRadio key={index} value={item.value}>
                {item.label}
              </UiRadio>
            ))}
          </UiRadioGroup>
        )
      }
      return () => (
        <>
          {props.selectType === 'select'
            ? buildSelect()
            : props.selectType === 'radio'
              ? buildRadio()
              : props.selectType === 'checkbox'
                ? buildCheckbox()
                : buildSelect()}
        </>
      )
    }
  })
}
