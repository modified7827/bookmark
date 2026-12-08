import {reactive, type Ref} from "vue";

// 全局消息 toast：模块级单例。
// 历史教训：曾经依赖 DefaultLayout provide + 页面 inject——但 provide 只对后代生效，
// 包裹布局的页面组件是父级而非后代，inject 永远拿到 undefined，
// 调用即抛 "x is not a function"，异步链在 UI 刷新前静默崩死。
// 单例不依赖组件层级方向，任何位置调用都安全。
export const messageStatus = reactive({
  message: "",
  messageShow: false
});

let messageCount = 0;
export const showMessage = (msg: string | Ref<string>) => {
  ++messageCount;
  messageStatus.message = String((msg as Ref<string>)?.value ?? msg);
  messageStatus.messageShow = true;
  setTimeout(() => {
    --messageCount;
    if (messageCount <= 0) {
      messageStatus.messageShow = false;
    }
  }, 1200);
};

// 兼容既有调用形态：useMessage() 直接返回可用的消息函数（不再可能为 undefined）
export const useMessage = () => showMessage;
