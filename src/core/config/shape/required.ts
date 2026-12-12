// 多个来源任选其一时，备用来源的所有文本字段都有值才算配置完成。
// 只有面板可使用脱敏后的保存标记，后端必须检查实际值。
export function alternativeConfigured(
  keys: string[] | undefined,
  values: Record<string, unknown>,
  savedFlags?: Record<string, unknown>,
): boolean {
  return (
    !!keys?.length &&
    keys.every((key) => {
      const value = values[key]
      return (
        (typeof value === 'string' && !!value.trim()) ||
        (value !== null && savedFlags?.[key + 'Set'] === true)
      )
    })
  )
}
