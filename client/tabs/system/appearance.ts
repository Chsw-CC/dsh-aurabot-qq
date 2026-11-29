import { Card, h } from '../../core/ui/ui.ts'

const palettes = [
  ['ink','墨青 · 琥珀'],
  ['lilac','丁香'], ['rose','樱粉'],
  ['sky','晴空'], ['mint','薄荷'],
  ['amber','杏茶'], ['slate','雾灰'],
]
const modes = [['auto','跟随系统'],['light','浅色'],['dark','深色']]
export function initialAppearance() {
  try {
    const saved = JSON.parse(localStorage.getItem('aurabot.appearance') || '{}')
    return { mode: modes.some(([id]) => id === saved.mode) ? saved.mode : 'auto',
      palette: palettes.some(([id]) => id === saved.palette) ? saved.palette : 'ink' }
  } catch { return { mode: 'auto', palette: 'ink' } }
}
export function Appearance({ appearance, changeAppearance }) {
  return h('div', { className: 'ab-grid' },
    h(Card, { title: '外观' },
      h('h4', null, '配色'), h('div', { className: 'ab-palettes' }, palettes.map(([id,name]) =>
        h('button', { key:id, type:'button', 'aria-pressed': appearance.palette === id,
          onClick: () => changeAppearance({ ...appearance, palette:id }) },
          h('i', { className:'ab-palette-swatch', 'data-palette':id, 'aria-hidden':true }, h('b')), name))),
      h('h4', null, '显示模式'), h('div', { className:'ab-seg' }, modes.map(([id,name]) =>
        h('button',{ key:id,type:'button',className:appearance.mode===id?'on':'','aria-pressed':appearance.mode===id,
          onClick:()=>changeAppearance({...appearance,mode:id}) },name)))))
}
