export const consoleTheme = `
.ab-root{
  --ab-ink:var(--ab-text);
  --ab-canvas:var(--ab-bg);
  --ab-accent-wash:color-mix(in srgb,var(--ab-card) 90%,var(--ab-sea));
  --ab-hair:color-mix(in srgb,var(--ab-sub) 16%,transparent);
  --ab-ease:cubic-bezier(.2,.8,.2,1);
  --ab-shadow:none;
  background:var(--ab-canvas);color:var(--ab-ink);
  font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI","PingFang SC","Microsoft YaHei UI",system-ui,sans-serif;
  -webkit-font-smoothing:antialiased
}
.ab-root .ab-wrap{grid-template-columns:220px minmax(0,1fr);gap:16px 28px}
.ab-wrap>.ab-sidebar,.ab-content>.ab-hero,.ab-root .ab-card,.ab-root .ab-stat,.ab-root .ab-note,.ab-root .ab-choice{
  border:1px solid var(--ab-hair);border-radius:12px;box-shadow:none
}
.ab-root .ab-card,.ab-root .ab-stat,.ab-content>.ab-hero{background:var(--ab-card)}
.ab-wrap>.ab-sidebar{background:transparent;border:0;border-right:1px solid var(--ab-hair);border-radius:0;top:0}
.ab-content>.ab-hero{padding:18px 22px}
.ab-hero:before,.ab-hero:after{display:none}
.ab-avatar-btn .ab-avatar{display:block;border-radius:16px;border:0;box-shadow:0 0 0 1px var(--ab-hair)}
.ab-avatar-btn,.ab-avatar-btn .ab-avatar-tip{border-radius:16px}
.ab-hero .ab-pill,.ab-root .ab-pill{box-shadow:none;background:transparent;border:1px solid var(--ab-hair)}
.ab-root .ab-btn{box-shadow:none;background-image:none}
.ab-root .ab-choice.on{box-shadow:none;background:var(--ab-accent-wash)}
.ab-directory{grid-template-columns:minmax(0,1fr);gap:14px;padding:6px 12px 16px 0;line-height:1.4}
.ab-brand{display:flex;align-items:center;gap:10px;padding:0 8px;font-size:17px;font-weight:650;letter-spacing:-.02em}
.ab-brand span{display:grid;place-items:center;color:var(--ab-deep);width:28px;height:28px}
.ab-directory input.ab-input{box-sizing:border-box;width:100%;min-width:0;background:var(--ab-card-2);border:1px solid transparent;border-radius:8px;font:inherit}
.ab-directory section{display:grid;gap:1px}
.ab-directory h2{margin:2px 10px 4px;color:var(--ab-dim);font-size:11.5px;font-weight:600;letter-spacing:.02em}
.ab-directory h2 svg{display:none}
.ab-directory button{position:relative;display:flex;align-items:center;gap:8px;min-height:32px;padding:6px 10px;border-radius:7px;font-size:13px;line-height:1.4;transition:background .12s}
.ab-directory button i{margin-left:auto;flex:none}
.ab-directory button[aria-current=page]{background:var(--ab-accent-wash);color:var(--ab-deep);font-weight:600}
.ab-directory button[aria-current=page]:before{display:none}
.ab-directory button:focus-visible,.ab-menu-bar button:focus-visible{outline:2px solid var(--ab-sea);outline-offset:-2px}
.ab-view{min-width:0}
.ab-view-title{margin:2px 2px 12px;color:var(--ab-ink);font-size:20px;font-weight:650;letter-spacing:-.02em}
.ab-stat .ic{display:grid;place-items:center;width:28px;height:28px;border-radius:8px;background:var(--ab-card-2)}
.ab-stat .n,.ab-usage-number{color:var(--ab-ink);letter-spacing:-.03em}
.ab-stat .ic svg{width:16px;height:16px;fill:none;stroke:var(--ab-sub);stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.ab-root .ab-card h3:before{display:none}
.ab-root .ab-switch:after{left:3px;transition:transform .2s var(--ab-ease)}
.ab-root .ab-switch.on:after{transform:translateX(17px)}
.ab-list{display:grid}
.ab-list-row{display:flex;align-items:center;gap:12px;padding:10px 2px;border-bottom:1px solid var(--ab-hair)}
.ab-list-row:last-of-type{border-bottom:0}
.ab-list-main{flex:1;min-width:0;display:flex;flex-direction:column}
.ab-connect .ab-input{width:min(320px,100%)}
@media(max-width:760px){
  .ab-view-title{font-size:18px;margin-bottom:8px}
  .ab-menu-bar{gap:10px;border:0;border-bottom:1px solid var(--ab-hair);border-radius:0;padding:2px 4px;font-weight:600;background:var(--ab-bg)}
  .ab-menu-bar>button,.ab-drawer-close{display:grid;place-items:center;width:44px;color:var(--ab-ink)}
  .ab-menu-bar>button svg,.ab-drawer-close svg{width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round}
  .ab-drawer-close{position:absolute;top:9px;right:8px}
  .ab-drawer .ab-directory{padding:4px 2px 12px}
  .ab-drawer{font-weight:400;border-right:1px solid var(--ab-hair)}
  .ab-drawer{transform:translateX(-100%);transition:transform .24s var(--ab-ease),overlay .24s allow-discrete,display .24s allow-discrete}
  .ab-drawer[open]{transform:none}
  .ab-drawer::backdrop{background:rgb(0 0 0 / .3);opacity:0;transition:opacity .22s,overlay .24s allow-discrete,display .24s allow-discrete}
  .ab-drawer[open]::backdrop{opacity:1}
  @starting-style{.ab-drawer[open]{transform:translateX(-100%)}.ab-drawer[open]::backdrop{opacity:0}}
}
@media(max-width:640px){
  .ab-content>.ab-hero{display:grid;grid-template-columns:auto minmax(0,1fr);gap:14px;padding:14px}
  .ab-hero .ab-avatar{width:52px;height:52px;border-radius:14px}
  .ab-hero-side{grid-column:1/-1;flex-direction:row;justify-content:space-between;border-top:1px solid var(--ab-hair);padding-top:10px}
  .ab-hero .ab-pill{white-space:nowrap;padding:2px 7px}
  .ab-grid.ab-g2{grid-template-columns:minmax(0,1fr)}
  .ab-connect .ab-input{width:100%}
}
@media(prefers-reduced-motion:reduce){
  .ab-root *,.ab-root *::before,.ab-root *::after,.ab-drawer::backdrop{animation:none!important;transition:none!important}
}
`
