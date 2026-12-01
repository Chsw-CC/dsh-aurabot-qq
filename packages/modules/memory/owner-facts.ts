// 旧版本根据主人绑定生成的事实也会被人物页投影成印象卡。
export async function removeSeededOwnerFacts(store) {
  for (const row of store.ownerFacts()) await store.remove(row.id)
}
