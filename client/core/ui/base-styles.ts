import accents from '../../../src/core/config/appearance.css'
import brandMark from './brand-mark.css'
import base from './base-styles.css'
import theme from './console-theme.css'
import controls from './console-controls.css'
import pathPicker from '../../tabs/system/schema-path.css'
import redesign from './redesign.css'
import personas from '../../tabs/system/personas.css'
import market from '../../tabs/system/market.css'
import tide from './tide.css'
import { appearanceCss } from '../../../src/core/config/appearance-css.ts'
import { typographyCss } from '../../../src/core/config/typography.ts'

export const CSS = [
  base,
  theme,
  appearanceCss,
  accents,
  controls,
  redesign,
  brandMark,
  pathPicker,
  personas,
  tide,
  market,
  typographyCss('.ab-root'),
].join('\n')
