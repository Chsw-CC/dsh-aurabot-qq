import React, { useRef } from '../core/ui/react.ts'
import { Btn } from '../core/ui/ui.ts'
import { Appearance } from '../tabs/appearance/Panel.tsx'
import styles from './welcome-appearance.css'

export function WelcomeAppearance({
  appearance,
  changeAppearance,
  systemDark,
  extraThemes,
  next,
  close,
}) {
  const ref = useRef(null)
  React.useLayoutEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="ab-welcome-appearance"
      aria-labelledby="ab-welcome-title"
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
    >
      <style>{styles}</style>
      <header>
        <h2 id="ab-welcome-title">选择控制台外观</h2>
        <p>选好配色，再开始认识控制台。之后可以在「外观」里更改。</p>
      </header>
      <section className="ab-welcome-options">
        <Appearance
          appearance={appearance}
          changeAppearance={changeAppearance}
          systemDark={systemDark}
          extraThemes={extraThemes}
          onboarding
        />
      </section>
      <footer>
        <Btn kind="ghost" onClick={close}>
          跳过引导
        </Btn>
        <Btn kind="primary" onClick={next}>
          开始布局导览
        </Btn>
      </footer>
    </dialog>
  )
}
