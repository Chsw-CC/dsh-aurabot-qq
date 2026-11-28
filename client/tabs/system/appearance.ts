import { Card, h } from '../../core/ui/ui.ts'

const palettes = [
  ['lilac','丁香','#7451a7','#ece5f8'], ['rose','樱粉','#a43f68','#f9e4ed'],
  ['sky','晴空','#22678b','#dfedf8'], ['mint','薄荷','#277360','#def2e9'],
  ['amber','杏茶','#90551c','#f6ead7'], ['slate','雾灰','#525f75','#e4e8ef'],
]
const modes = [['auto','跟随系统'],['light','浅色'],['dark','深色']]
export function initialAppearance() {
  try {
    const saved = JSON.parse(localStorage.getItem('aurabot.appearance') || '{}')
    return { mode: modes.some(([id]) => id === saved.mode) ? saved.mode : 'auto',
      palette: palettes.some(([id]) => id === saved.palette) ? saved.palette : 'lilac' }
  } catch { return { mode: 'auto', palette: 'lilac' } }
}
export function Appearance({ appearance, changeAppearance }) {
  return h('div', { className: 'ab-grid' },
    h(Card, { title: '外观' },
      h('h4', null, '配色'), h('div', { className: 'ab-palettes' }, palettes.map(([id,name,ink,soft]) =>
        h('button', { key:id, type:'button', 'aria-pressed': appearance.palette === id,
          onClick: () => changeAppearance({ ...appearance, palette:id }) },
          h('i', { style:{ background:soft } }, h('b', { style:{ background:ink } })), name))),
      h('h4', null, '显示模式'), h('div', { className:'ab-seg' }, modes.map(([id,name]) =>
        h('button',{ key:id,type:'button',className:appearance.mode===id?'on':'','aria-pressed':appearance.mode===id,
          onClick:()=>changeAppearance({...appearance,mode:id}) },name)))))
}
