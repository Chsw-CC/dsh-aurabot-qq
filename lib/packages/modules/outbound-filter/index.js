export const usage = '每项填写一个需要拦截的正则表达式，保存后生效。命中规则会取消发送；无效的表达式需要修正后才能恢复发送。';
export { config, description, name } from "./config.js";
export { apply } from "./filter.js";
