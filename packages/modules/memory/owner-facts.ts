// 旧版本根据主人绑定生成的事实也会被人物页投影成印象卡。
export function removeSeededOwnerFacts(store) {
  for (const row of store.ownerFacts()) store.remove(row.id)
}
