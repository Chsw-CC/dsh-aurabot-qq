// 优先用本机等宽字体显示拉丁字符和数字，汉字由后面的中文无衬线字体补齐。
// 主面板嵌入 DSH，样式仅作用于自己的根节点。独立页面可直接使用 :root。
export function typographyCss(root: '.ab-root' | ':root') {
  return `
${root}{
  --ab-font:"Cascadia Mono","JetBrains Mono",SFMono-Regular,Menlo,Consolas,
    "Liberation Mono","DejaVu Sans Mono","Roboto Mono","Droid Sans Mono",ui-monospace,
    "PingFang SC","Noto Sans SC","Microsoft YaHei UI","Microsoft YaHei","HarmonyOS Sans SC",
    "Noto Sans CJK SC","Source Han Sans SC",monospace;
  font-family:var(--ab-font);
  font-variant-numeric:tabular-nums;
  font-variant-ligatures:none;
}
${root} :is(button,input,select,option,textarea,pre,code,kbd,samp){
  font-family:inherit;
  font-variant-numeric:inherit;
  font-variant-ligatures:inherit;
}
`
}
