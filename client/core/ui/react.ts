declare const require: (id: string) => any

const React: any = require('react')

export const useId = React.useId
export const useState = React.useState
export const useEffect = React.useEffect
export const useRef = React.useRef
export const useCallback = React.useCallback
export const useMemo = React.useMemo
export const Fragment = React.Fragment

export default React
