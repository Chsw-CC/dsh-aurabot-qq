// 密级只限制模型可见性，不影响本地保存、编辑和删除。
export function isSecretMemory(item: { cls?: unknown }) {
  return typeof item?.cls === 'string' && item.cls.trim().toLowerCase() === 'secret'
}
