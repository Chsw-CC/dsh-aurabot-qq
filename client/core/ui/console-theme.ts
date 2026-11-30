import { redesignCss } from './redesign-css.ts'
import { appearanceCss } from '../../../src/core/config/appearance-css.ts'

export const consoleTheme = `
.ab-root{
  --ab-lift:0 2px 7px rgb(25 42 67 / .055);
  --ab-ease:cubic-bezier(.22,1,.36,1);
  --ab-spring:cubic-bezier(.34,1.3,.64,1);
  padding:0!important;
  background:var(--ab-canvas);color:var(--ab-ink);
  font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI Variable Text","Segoe UI","PingFang SC","Microsoft YaHei UI",system-ui,sans-serif;
  font-feature-settings:"tnum" 0;-webkit-font-smoothing:antialiased;letter-spacing:.01em
}
.ab-root .ab-wrap{grid-template-columns:clamp(238px,19vw,278px) minmax(0,1fr);gap:0 clamp(16px,2vw,32px);max-width:1570px;padding:18px clamp(16px,2vw,32px) 26px 12px}
.ab-root .ab-content{padding-top:0;padding-bottom:40px}

.ab-wrap>.ab-sidebar{position:sticky;top:0;height:100cqh;height:100dvh;max-height:100%;overflow:hidden;background:var(--ab-rail);border:0;border-right:1px solid var(--ab-hair);border-radius:0;display:flex}
.ab-route-rail{display:flex;flex-direction:column;align-items:center;gap:8px;padding:12px 4px;background:var(--ab-card);border-right:1px solid var(--ab-hair);overflow:auto;flex:none;width:44px;box-sizing:border-box}
.ab-route-rail button{display:grid;place-items:center;border:0;border-radius:10px;width:34px;height:36px;background:transparent;color:var(--ab-sub);cursor:pointer;font:inherit}.ab-route-rail button:hover,.ab-route-rail button[aria-current=page]{color:var(--ab-sea);background:var(--ab-accent-wash)}.ab-route-rail svg{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round}
.ab-reset-picker{position:relative;display:inline-flex;align-items:center}.ab-reset-chevron,.ab-reset-options button{border:0;background:transparent;color:var(--ab-sub);cursor:pointer;font:inherit}.ab-reset-chevron{min-width:26px;min-height:30px;border-radius:6px}.ab-reset-chevron:hover,.ab-reset-options button:hover{background:var(--ab-accent-wash);color:var(--ab-ink)}.ab-reset-options{position:absolute;z-index:8;top:100%;right:0;width:min(250px,74vw);max-height:300px;overflow:auto;display:grid;gap:3px;padding:8px;background:var(--ab-card);border:1px solid var(--ab-hair);border-radius:10px;box-shadow:0 5px 20px #182a3b1c}.ab-reset-options button{text-align:left;padding:5px 8px;border-radius:6px;overflow-wrap:anywhere}.ab-plugin-controls .ab-reset-options input.ab-input{width:100%;box-sizing:border-box}
.ab-setting-actions{display:flex;align-items:flex-start;gap:6px;max-width:100%;min-width:0}.ab-setting-actions>:first-child{min-width:0}.ab-field-reset{cursor:pointer;flex:none;align-self:center;border:0;border-radius:7px;background:transparent;color:var(--ab-sub);font:inherit;font-size:17px;min-width:28px;min-height:28px}.ab-field-reset:hover,.ab-field-reset:focus-visible{background:var(--ab-accent-wash);color:var(--ab-sea)}
.ab-runtime{position:absolute;inset:auto 14px 3px auto;z-index:8;font-size:12px}.ab-runtime>button{display:flex;align-items:center;gap:8px;border:1px solid var(--ab-hair);border-radius:12px;padding:3px 10px;background:var(--ab-card);color:var(--ab-sub);font:inherit;cursor:pointer}.ab-runtime-pop{position:absolute;right:0;bottom:100%;min-width:235px;max-height:52vh;overflow:auto;padding:14px;box-sizing:border-box;background:var(--ab-card);border:1px solid var(--ab-hair);border-radius:12px;box-shadow:0 5px 20px #182a3b1c}.ab-runtime-pop strong{display:block;margin:5px 0 8px}.ab-runtime-bot{display:flex;align-items:center;gap:8px;padding:5px 0}.ab-runtime-bot>.ab-account-identity{flex:1}.ab-runtime-bot .ab-account-avatar{width:32px;height:32px;font-size:14px;border-radius:10px}.ab-runtime-bot small{display:block;color:var(--ab-sub)}.ab-runtime-pop dl{display:grid;grid-template-columns:auto 1fr;margin:0;gap:5px}.ab-runtime-pop dd{margin:0;text-align:right}.ab-root{position:relative}.ab-runtime-pop dt{color:var(--ab-sub)}.ab-directory{min-width:0;flex:1;display:flex;flex-direction:column;gap:10px;padding:14px 12px 10px;min-height:0;line-height:1.4}
.ab-brand{display:flex;align-items:center;gap:9px;padding:2px 8px 4px;font-size:16px;font-weight:650;letter-spacing:-.01em}
.ab-brand span{border-radius:9px;background:var(--ab-accent-wash);display:grid;place-items:center;color:var(--ab-ink);width:24px;height:24px}
.ab-directory input.ab-input{box-sizing:border-box;width:100%;min-width:0;height:32px;padding:0 10px;background:var(--ab-card);border:1px solid var(--ab-hair);border-radius:8px;font:inherit;font-size:13px;transition:border-color .2s var(--ab-ease),box-shadow .2s var(--ab-ease)}
.ab-directory input.ab-input:focus{outline:0;border-color:color-mix(in srgb,var(--ab-sea) 55%,transparent);box-shadow:0 0 0 3px color-mix(in srgb,var(--ab-sea) 16%,transparent)}
.ab-tree{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;margin:0 -12px;padding:0 12px 8px;scrollbar-width:thin;scrollbar-color:var(--ab-hair-2) transparent}
@media(min-width:761px){
  .ab-root .ab-wrap{height:100%;box-sizing:border-box;grid-template-rows:minmax(0,1fr);align-content:stretch}
  .ab-wrap>.ab-sidebar{height:100%;position:static;box-sizing:border-box}
  .ab-root .ab-content{overflow:auto;min-height:0;overscroll-behavior:contain;scrollbar-gutter:stable;padding-right:16px}
  .ab-wrap>.ab-sidebar{gap:9px;background:transparent;border:0;overflow:visible}
  .ab-sidebar>.ab-route-rail,.ab-sidebar>.ab-directory{border:1px solid var(--ab-hair);background:var(--ab-card);border-radius:15px;box-shadow:var(--ab-lift)}
  .ab-sidebar>.ab-route-rail{padding:9px 4px;width:47px;align-self:flex-start;max-height:100%}
  .ab-sidebar>.ab-directory{padding:14px 10px 8px}
  .ab-content>.ab-topbar{margin:0;padding:0 2px;min-height:32px;flex:none;background:var(--ab-canvas)}
  .ab-content .ab-view-heading{min-height:48px}
  .ab-content>*{flex-shrink:0}
}
.ab-grid>*{min-width:0}.ab-root .ab-ruletable{border-collapse:collapse;width:100%;min-width:570px;table-layout:fixed;font-size:13px;color:var(--ab-ink);margin:10px 0}.ab-ruletable th{text-align:left;padding:7px 6px;color:var(--ab-sub);background:var(--ab-canvas);font-size:12px;font-weight:550;white-space:nowrap}.ab-ruletable td{padding:6px 5px;border-bottom:1px solid var(--ab-hair)}.ab-ruletable :is(.ab-input,.ab-sel){width:100%!important;min-width:0!important;max-width:100%;box-sizing:border-box}.ab-ruletable th:first-child{width:12%}.ab-ruletable th:nth-child(2){width:23%}.ab-ruletable th:nth-child(4){width:13%;text-align:center}.ab-ruletable td:nth-child(4){text-align:center}.ab-ruletable th:last-child{width:15%}.ab-ruletable td:last-child button{padding-inline:3px}.ab-rule-panel{display:grid;gap:12px;min-width:0}.ab-rule-panel>.ab-card{min-width:0}.ab-rule-composer{display:flex;align-items:center;gap:8px;border:1px solid var(--ab-hair-2);border-radius:20px;padding:5px 6px 5px 14px;background:var(--ab-card)}
.ab-rule-composer>.ab-setting-actions{flex:1;min-width:0}.ab-rule-composer .ab-setting-actions textarea{max-width:none}.ab-rule-composer:focus-within{border-color:var(--ab-sea)}.ab-rule-composer .ab-textarea{border:0;flex:1;min-width:0;background:transparent;width:auto}.ab-rule-composer .ab-btn{border-radius:16px}.ab-rule-example{background:none;border:0;color:var(--ab-sea);font:inherit;font-size:12px;padding:6px;cursor:pointer}
.ab-about-foot:not(:empty){border-top:1px solid var(--ab-hair);padding-top:5px}
.ab-about-foot:empty,.ab-pinned:empty{display:none}
.ab-pinned{padding-bottom:4px;margin-bottom:0;border-bottom:1px solid var(--ab-hair)}
.ab-directory .ab-pinned button{min-height:34px;color:var(--ab-ink);font-weight:550}
.ab-tree section{margin-top:4px}.ab-tree>section:first-child{margin-top:0}
.ab-tree h2{margin:0;font:inherit}
.ab-directory .ab-tree-head{display:flex;align-items:center;gap:9px;width:100%;min-height:34px;padding:6px 8px;border-radius:8px;color:var(--ab-ink);font-size:13.5px;font-weight:500;text-align:left;transition:background .18s var(--ab-ease),color .18s}
.ab-tree-head svg{flex:none;width:16px;height:16px;fill:none;stroke:var(--ab-sub);stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;transition:stroke .18s}
.ab-tree-head span{flex:1;min-width:0}
.ab-tree-head .chev{width:14px;height:14px;stroke:var(--ab-dim);transition:transform .28s var(--ab-ease)}
.ab-tree section.open .chev{transform:rotate(90deg)}
.ab-tree section.active>h2 .ab-tree-head{color:var(--ab-ink);font-weight:600}
.ab-tree section.active>h2 .ab-tree-head svg:first-child{stroke:var(--ab-ink)}
.ab-tree-body{display:grid;grid-template-rows:0fr;transition:grid-template-rows .32s var(--ab-ease),opacity .24s var(--ab-ease);opacity:0}
.ab-tree section.open>.ab-tree-body{grid-template-rows:1fr;opacity:1}
.ab-tree-list{min-height:0;overflow:hidden;position:relative;margin-left:16px;padding:2px 0 4px 12px}
.ab-tree-list:before{content:"";position:absolute;left:0;top:4px;bottom:6px;width:1px;background:var(--ab-hair-2)}
.ab-directory .ab-tree-item{position:relative;display:flex;align-items:center;gap:8px;width:100%;min-height:30px;margin:1px 0;padding:5px 10px;border-radius:7px;color:var(--ab-sub);font-size:13px;text-align:left;transition:background .18s var(--ab-ease),color .18s,box-shadow .18s,transform .18s var(--ab-ease)}
.ab-tree-item span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ab-tree-item i{flex:none;margin-left:auto}
.ab-directory .ab-tree-item:hover,.ab-directory .ab-tree-head:hover{background:color-mix(in srgb,var(--ab-ink) 5%,transparent);color:var(--ab-ink)}
.ab-directory .ab-tree-item:active{transform:scale(.985)}
.ab-directory .ab-tree-item[aria-current=page]{background:var(--ab-accent-wash);color:var(--ab-deep);font-weight:650;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ab-sea) 19%,transparent)}
.ab-directory .ab-tree-item[aria-current=page]:before{content:"";position:absolute;left:-13px;top:8px;bottom:8px;width:2px;border-radius:2px;background:var(--ab-sea)}
.ab-directory button:focus-visible,.ab-menu-bar button:focus-visible{outline:2px solid var(--ab-sea);outline-offset:-2px}
.ab-nav-foot{border-top:1px solid var(--ab-hair);margin:0 -12px;padding:8px 12px 0}
.ab-directory .ab-nav-status{display:flex;align-items:center;gap:8px;width:100%;min-height:32px;padding:5px 8px;border-radius:8px;color:var(--ab-sub);font-size:12.5px;text-align:left;transition:background .18s}
.ab-nav-status span{flex:1}
.ab-nav-status b{font-weight:500;color:var(--ab-dim);font-variant-numeric:tabular-nums}
.ab-directory .ab-nav-status:hover{background:color-mix(in srgb,var(--ab-ink) 5%,transparent);color:var(--ab-ink)}

.ab-topbar{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:14px;min-height:48px;margin:-18px -28px 0 -32px;padding:0 28px 0 32px;background:color-mix(in srgb,var(--ab-bg) 80%,transparent);backdrop-filter:saturate(1.6) blur(14px);border-bottom:1px solid transparent;transition:border-color .2s}
.ab-topbar-state{display:inline-flex;align-items:center;gap:7px;color:var(--ab-sub);font-size:12.5px}
.ab-topbar .ab-switch-row{display:inline-flex;align-items:center;gap:8px;font-size:12.5px;color:var(--ab-sub)}
.ab-crumbs{display:flex;align-items:center;gap:8px;color:var(--ab-dim);font-size:13px}
.ab-root details>summary{cursor:pointer;list-style:none;display:flex;align-items:center;gap:8px;border-radius:7px;transition:color .18s}
.ab-root details>summary::-webkit-details-marker{display:none}
.ab-root details>summary:before{content:"";flex:none;width:6px;height:6px;margin:0 3px 0 2px;border-right:1.6px solid var(--ab-dim);border-bottom:1.6px solid var(--ab-dim);transform:rotate(-45deg);transition:transform .28s var(--ab-ease)}
.ab-root details[open]>summary:before{transform:rotate(45deg)}
.ab-root details>summary:hover{color:var(--ab-ink)}
.ab-root .ab-about-sum summary:before{display:none}
.ab-root details[open]>:not(summary){animation:ab-enter .3s var(--ab-ease) both}
.ab-capability-note{margin:1em 0}
.ab-capability-note header{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px}
.ab-capability-note ul{display:grid;gap:2px;list-style:none;margin:4px 0 0;padding:0}
.ab-capability-note code{font-size:inherit;overflow-wrap:anywhere}
.ab-capability-note details{margin-top:4px}
.ab-crumbs b{color:var(--ab-ink);font-weight:600}
.ab-view{min-width:0;animation:ab-enter .38s var(--ab-ease) both}
.ab-view-title{margin:0 2px 14px;color:var(--ab-ink);font-size:22px;font-weight:650;letter-spacing:-.02em}
@keyframes ab-enter{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}

.ab-content>.ab-hero,.ab-root .ab-card,.ab-root .ab-stat,.ab-root .ab-note,.ab-root .ab-choice{border:1px solid var(--ab-hair);border-radius:14px;box-shadow:none}
.ab-root .ab-card,.ab-root .ab-stat,.ab-content>.ab-hero{background:var(--ab-card);box-shadow:var(--ab-lift);transition:border-color .2s var(--ab-ease),box-shadow .2s var(--ab-ease)}
.ab-root .ab-card:hover,.ab-root .ab-stat:hover{border-color:var(--ab-hair-2)}
.ab-content>.ab-hero{padding:18px 22px}
.ab-hero:before,.ab-hero:after{display:none}
.ab-avatar-btn .ab-avatar{display:block;border-radius:16px;border:0;box-shadow:0 0 0 1px var(--ab-hair)}
.ab-avatar-btn,.ab-avatar-btn .ab-avatar-tip{border-radius:16px}
.ab-hero .ab-pill,.ab-root .ab-pill{box-shadow:none;background:var(--ab-card-2);border:1px solid transparent}
.ab-root .ab-btn{box-shadow:none;background-image:none;transition:background .18s var(--ab-ease),border-color .18s,transform .12s var(--ab-ease)}
.ab-root .ab-btn:active{transform:scale(.97)}
.ab-root .ab-input,.ab-root .ab-textarea,.ab-root select{transition:border-color .2s var(--ab-ease),box-shadow .2s var(--ab-ease)}
.ab-root .ab-input:focus,.ab-root .ab-textarea:focus{outline:0;border-color:color-mix(in srgb,var(--ab-sea) 55%,transparent);box-shadow:0 0 0 3px color-mix(in srgb,var(--ab-sea) 16%,transparent)}
.ab-root .ab-choice{transition:background .2s var(--ab-ease),border-color .2s}
.ab-root .ab-choice.on{box-shadow:none;background:var(--ab-accent-wash);border-color:color-mix(in srgb,var(--ab-sea) 35%,transparent)}
.ab-stat .ic{display:grid;place-items:center;width:28px;height:28px;border-radius:8px;background:var(--ab-card-2)}
.ab-stat .n,.ab-usage-number{color:var(--ab-ink);letter-spacing:-.03em;font-variant-numeric:tabular-nums}
.ab-stat .ic svg{width:16px;height:16px;fill:none;stroke:var(--ab-sub);stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.ab-root .ab-card h3:before{display:none}
.ab-root .ab-switch{transition:background .24s var(--ab-ease)}
.ab-root .ab-switch:after{left:3px;transition:transform .32s var(--ab-spring)}
.ab-root .ab-switch.on:after{transform:translateX(17px)}
.ab-root .ab-toast{animation:ab-toast .34s var(--ab-spring) both}
@keyframes ab-toast{from{opacity:0;transform:translateY(10px) scale(.96)}to{opacity:1}}
.ab-root .ab-savebar{animation:ab-enter .3s var(--ab-ease) both;backdrop-filter:saturate(1.6) blur(14px)}
.ab-chat-settings .ab-row{padding:7px 0;gap:8px}
.ab-chat-settings .ab-grp-row>.ab-row>.ab-label{flex:initial;width:auto}
.ab-chat-settings .ab-grp-row{gap:6px 12px}
.ab-chat-settings .ab-grp-row>.ab-row{gap:5px}
.ab-brand{font-size:18px;letter-spacing:-.03em}
.ab-root .ab-view-heading .ab-view-title{font-size:clamp(21px,1.8vw,28px);letter-spacing:-.025em}
.ab-root .ab-plugin-controls{gap:6px 8px}
.ab-plugin-controls>label,.ab-plugin-controls>.ab-reset-picker,.ab-plugin-controls>.ab-btn.danger{border:1px solid var(--ab-hair);border-radius:9px;background:var(--ab-card);min-height:32px;box-sizing:border-box}
.ab-plugin-controls>label{padding:4px 9px;color:var(--ab-sub);font-size:12px}
.ab-plugin-controls .ab-reset-picker>.ab-btn,.ab-plugin-controls .ab-reset-chevron{height:30px;min-height:30px}
.ab-plugin-controls .ab-reset-chevron{display:grid;place-items:center;width:27px;min-width:27px;border-left:1px solid var(--ab-hair);border-radius:0 8px 8px 0}
.ab-plugin-controls svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round}
.ab-plugin-controls>.ab-btn.danger{display:inline-flex;align-items:center;gap:5px;padding-inline:9px}
.ab-plugin-controls .ab-switch{flex:none}
.ab-root .ab-card>p.ab-desc{color:var(--ab-sub);line-height:1.6}
.ab-root .ab-card:has(>.ab-row)>p.ab-desc{margin-bottom:12px}
.ab-root .ab-field-reset{border:1px solid transparent;color:var(--ab-dim);width:30px;height:30px}
.ab-root .ab-setting-actions:hover>.ab-field-reset,.ab-root .ab-field-reset:focus-visible{background:var(--ab-card-2);border-color:var(--ab-hair)}
.ab-view-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.ab-plugin-controls{margin-inline-start:auto;display:flex;justify-content:flex-end;align-items:center;gap:8px 14px;flex-wrap:wrap;max-width:100%}.ab-plugin-controls label{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;font-size:13px}.ab-plugin-controls input.ab-input{width:10em;max-width:100%}.ab-view-heading .ab-view-title{margin:0}.ab-schema-table{max-width:100%;overflow:auto}.ab-about-foot{display:grid}
.ab-radio-option{display:inline-flex;align-items:center;gap:6px;cursor:pointer}.ab-radio-option input{accent-color:var(--ab-sea)}
.ab-binding-form{display:flex;align-items:end;gap:10px;flex-wrap:wrap}
.ab-binding-form label{display:grid;gap:4px;font-size:12px;color:var(--ab-sub);min-width:0}
.ab-binding-form .ab-input{width:145px;max-width:100%}
.ab-inbound-form label{width:min(100%,20rem)}
.ab-inbound-form .ab-input{width:100%}
.ab-content details>summary{list-style:none;display:flex;align-items:center;justify-content:space-between;gap:1em;min-height:38px;padding:5px 12px;cursor:pointer;border-radius:10px;background:var(--ab-accent-wash);font-weight:550;color:var(--ab-ink)}
.ab-content details>summary::-webkit-details-marker{display:none}
.ab-content details>summary:after{content:'';width:8px;height:8px;margin-right:4px;border:solid var(--ab-sea);border-width:0 2px 2px 0;transform:rotate(45deg);transition:transform .18s ease}
.ab-content details[open]>summary:after{transform:rotate(225deg)}
.ab-content details[open]>summary{margin-bottom:9px}
.ab-fold-heading{display:flex;align-items:center;gap:12px}
.ab-root .ab-fold-heading h3{flex:1;min-width:0;margin:0}
.ab-fold-trigger{width:100%;min-height:42px;display:flex;align-items:center;gap:8px;text-align:start;background:none;border:0;padding:3px 0;color:inherit;font:inherit;cursor:pointer}
.ab-fold-trigger>span{flex:1}
.ab-fold-trigger small{color:var(--ab-sub);font-weight:400}
.ab-fold-trigger i{display:grid;place-items:center;width:32px;height:32px;flex:none;color:var(--ab-sea);background:var(--ab-accent-wash);border-radius:9px}
.ab-fold-trigger i:after{content:'';width:8px;height:8px;border:solid currentColor;border-width:0 1.8px 1.8px 0;transform:translateY(-2px) rotate(45deg);transition:transform .2s ease}
.ab-fold-trigger[aria-expanded=true] i:after{transform:translateY(2px) rotate(225deg)}
.ab-fold-trigger:focus-visible{outline:2px solid var(--ab-sea);outline-offset:3px;border-radius:6px}
.ab-root .ab-logs{font:inherit;font-size:13px;line-height:1.65;background:var(--ab-card)}
.ab-root .ab-log,.ab-root .ab-log-raw{padding:6px 12px;border-bottom:1px solid var(--ab-hair)}
.ab-log .t{font-variant-numeric:tabular-nums}
.ab-log-raw{overflow-wrap:anywhere}
.ab-accounts{padding:16px 20px;border:1px solid var(--ab-hair);border-radius:14px;background:var(--ab-card)}
.ab-accounts header,.ab-account-controls,.ab-account-controls label,.ab-account-status{display:flex;align-items:center;gap:8px}
.ab-accounts header{justify-content:space-between;flex-wrap:wrap;gap:12px;margin-bottom:14px}
.ab-accounts h2{font-size:17px;margin:0}
.ab-account-controls{flex-wrap:wrap;gap:14px;font-size:12px;color:var(--ab-sub)}
.ab-account-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,21rem),1fr));gap:8px}
.ab-account{display:flex;align-items:center;gap:12px;padding:12px;border:1px solid var(--ab-hair);border-radius:11px;background:var(--ab-card-2);color:inherit;text-align:left;cursor:pointer;font:inherit}
.ab-account:hover{border-color:var(--ab-sea)}
.ab-account-identity{display:flex;align-items:center;gap:9px;min-width:0}.ab-account-avatar{position:relative;display:grid;place-items:center;flex:none;width:42px;height:42px;border-radius:12px;overflow:hidden;background:var(--ab-accent-wash);color:var(--ab-deep);font-size:18px}
.ab-account-avatar img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.ab-account-name{display:grid;min-width:0;flex:1}
.ab-account-name>*{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ab-account small,.ab-account-status{font-size:12px;color:var(--ab-sub)}
.ab-message-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;align-items:start}
.ab-message-stat{padding:14px 18px;border:1px solid var(--ab-hair);border-radius:12px;background:var(--ab-card)}
.ab-message-stat>span,.ab-message-stat summary>span{display:block;color:var(--ab-sub);font-size:13px}
.ab-message-stat strong,.ab-usage-total strong{display:block;font-size:28px;line-height:1.35;letter-spacing:-.04em;font-variant-numeric:tabular-nums}
.ab-root .ab-message-stat summary{display:block;position:relative}
.ab-root .ab-message-stat summary:before{position:absolute;right:0;top:45%}
.ab-message-stat dl{display:grid;grid-template-columns:1fr auto;gap:6px;margin:12px 0 0;border-top:1px solid var(--ab-hair);padding-top:10px}
.ab-message-stat dd{margin:0}
.ab-usage-total{display:flex;align-items:baseline;gap:7px;margin-top:14px}
.ab-calendar{margin:12px 0}
.ab-calendar>.ab-btn{font-variant-numeric:tabular-nums;gap:12px}
.ab-calendar-sheet{max-width:320px;margin:8px 0;padding:12px;border:1px solid var(--ab-hair-2);border-radius:12px;background:var(--ab-card);box-shadow:var(--ab-lift)}
.ab-calendar-head,.ab-calendar-foot{display:flex;align-items:center;justify-content:space-between;gap:8px}
.ab-calendar-head button,.ab-calendar-grid button{min-height:34px;border:0;border-radius:7px;color:var(--ab-ink);background:transparent;font:inherit;cursor:pointer}
.ab-calendar-head button{width:36px;font-size:21px}
.ab-calendar button:disabled{opacity:.32;cursor:default}
.ab-calendar button:focus-visible{outline:2px solid var(--ab-sea);outline-offset:-2px}
.ab-calendar-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));row-gap:3px;margin:7px 0 10px;text-align:center;font-variant-numeric:tabular-nums}
.ab-calendar-grid small,.ab-calendar-foot small{color:var(--ab-sub)}
.ab-calendar-grid button[aria-pressed=true]{background:var(--ab-accent-wash)}
.ab-calendar-grid button[data-boundary=true]{background:var(--ab-sea);color:white}
.ab-calendar-grid button:not(:disabled):hover{box-shadow:inset 0 0 0 1px var(--ab-sea)}
.ab-calendar-foot{border-top:1px solid var(--ab-hair);padding-top:8px}
.ab-list{display:grid}
.ab-list-row{display:flex;align-items:center;gap:12px;padding:10px 2px;border-bottom:1px solid var(--ab-hair)}
.ab-list-row:last-of-type{border-bottom:0}
.ab-list-main{flex:1;min-width:0;display:flex;flex-direction:column}
.ab-connect .ab-input{width:min(320px,100%)}

@media(max-width:760px){
  .ab-root .ab-wrap{padding:0 12px}
  .ab-root .ab-content{padding-top:4px}
  .ab-root .ab-view-heading{align-items:flex-start;gap:10px;margin:4px 0 12px}
  .ab-root .ab-plugin-controls{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;width:100%}
  .ab-root .ab-plugin-controls>label,.ab-root .ab-plugin-controls>.ab-reset-picker{justify-content:space-between}
  .ab-root .ab-plugin-controls>.ab-btn.danger{justify-content:center}
  .ab-root .ab-plugin-controls>input,.ab-root .ab-plugin-controls>.ab-small{grid-column:1/-1}
  .ab-root .ab-field-reset{width:38px;height:38px}
  .ab-root .ab-plugin-controls>label{font-size:12px;order:-2}
  .ab-root .ab-plugin-controls>.ab-reset-picker{order:-1}
  .ab-root .ab-plugin-controls>.ab-btn{min-height:36px;justify-content:center}
  .ab-root .ab-plugin-controls>.ab-reset-picker,.ab-root .ab-plugin-controls>label,.ab-root .ab-plugin-controls>.ab-btn.danger{min-height:40px}
  .ab-topbar{position:static;min-height:38px;margin:0;padding:0 2px;background:transparent}
  .ab-topbar:not(:has(.ab-switch-row)){display:none}
  .ab-topbar .ab-crumbs{display:none}
  .ab-view-title{font-size:19px;margin-bottom:10px}
  .ab-drawer .ab-route-rail{width:48px;padding:12px 2px}.ab-drawer .ab-route-rail button{width:42px;min-height:44px}.ab-runtime{position:fixed;bottom:3px;right:8px}.ab-menu-bar{gap:8px;border:0;border-bottom:1px solid var(--ab-hair);border-radius:0;padding:2px 4px;margin:0 -12px;font-weight:600;background:color-mix(in srgb,var(--ab-bg) 82%,transparent);backdrop-filter:saturate(1.6) blur(14px)}
  .ab-menu-bar>button,.ab-drawer-close{display:grid;place-items:center;width:44px;color:var(--ab-ink)}
  .ab-menu-bar>button svg,.ab-drawer-close svg{width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round}
  .ab-drawer-close{position:absolute;top:10px;right:8px;z-index:1}
  .ab-drawer{padding:0;background:var(--ab-rail);border-right:1px solid var(--ab-hair);font-weight:400;display:flex}
  .ab-drawer:not([open]){display:none}
  .ab-drawer .ab-directory{padding:14px 12px 10px;height:100%;box-sizing:border-box}
  .ab-drawer{transform:translateX(-100%);transition:transform .34s var(--ab-ease),overlay .34s allow-discrete,display .34s allow-discrete}
  .ab-drawer[open]{transform:none}
  .ab-drawer::backdrop{background:rgb(0 0 0 / .32);backdrop-filter:blur(2px);opacity:0;transition:opacity .3s,overlay .34s allow-discrete,display .34s allow-discrete}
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
.ab-add-bot{box-sizing:border-box;width:min(580px,94vw);max-height:85dvh;overflow:auto;padding:22px;border:1px solid var(--ab-hair);border-radius:16px;background:var(--ab-card);color:var(--ab-ink);box-shadow:var(--ab-lift)}.ab-add-bot::backdrop{background:#23345154;backdrop-filter:blur(3px)}.ab-add-bot header{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px}.ab-add-bot h2{margin:0;font-size:20px}
.ab-nav-menu{position:fixed;inset:auto;margin:0;padding:5px;min-width:166px;max-width:calc(100vw - 12px);box-sizing:border-box;background:var(--ab-card);color:var(--ab-ink);border:1px solid var(--ab-hair);border-radius:12px;box-shadow:0 8px 28px #23395624;font:inherit;z-index:100}
.ab-nav-menu>button{display:block;width:100%;border:0;background:transparent;color:inherit;padding:9px 12px;border-radius:7px;text-align:left;cursor:pointer;font:inherit}
.ab-nav-menu>button:hover,.ab-nav-menu>button:focus-visible{background:var(--ab-accent-wash);color:var(--ab-deep)}
.ab-nav-menu form{display:grid;gap:9px;padding:6px}.ab-nav-menu label{display:grid;gap:4px}
.ab-route-rail button[data-rail=logs]{margin-top:auto}.ab-route-rail:has([data-rail]){align-self:stretch}
.ab-setting-actions:has(>.ab-switch){align-items:center;justify-content:flex-end}.ab-root .ab-row:has(.ab-ctl .ab-switch){align-items:center}.ab-row>.ab-ctl:has(.ab-switch){align-self:center;display:flex;justify-content:flex-end;align-items:center}
.ab-root .ab-message-stats{align-items:stretch}.ab-message-stat dl.ab-media-counts{display:flex;flex-wrap:wrap;gap:5px 16px}.ab-media-counts>div{display:flex;gap:5px;align-items:baseline}.ab-media-counts dd{font-weight:650}
.ab-rename-dialog{width:min(320px,86vw);box-sizing:border-box;margin:auto;padding:20px;border:1px solid var(--ab-hair);border-radius:14px;background:var(--ab-card);color:var(--ab-ink);box-shadow:var(--ab-lift)}
.ab-rename-dialog::backdrop{background:#23345155}
.ab-rename-dialog form,.ab-rename-dialog label{display:grid;gap:10px}.ab-rename-dialog form{gap:20px}.ab-rename-dialog .ab-flex{justify-content:flex-end}
.ab-root .ab-chat-settings .ab-grp-row{display:block}
.ab-root .ab-chat-settings .ab-grp-row>.ab-row{flex-direction:row;align-items:center;gap:12px}
.ab-root .ab-chat-settings .ab-grp-row>.ab-row>.ab-label{flex:1.4;min-width:0;padding-top:0}
.ab-root .ab-chat-settings .ab-row .ab-label small{max-width:none}
.ab-root .ab-chat-settings .ab-grp-row>.ab-row>.ab-ctl{width:auto;flex:1;justify-content:flex-end}
.ab-quiet-period{display:grid;width:min(100%,260px);gap:6px}
.ab-time-pair{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:6px;align-items:center}
.ab-time-pair input.ab-input{width:100%;min-width:0;box-sizing:border-box}
.ab-quiet-status{display:flex;justify-content:flex-end;align-items:center;gap:8px}
.ab-account-status{white-space:nowrap;flex:none}
.ab-root .ab-row:has(.ab-setting-actions){align-items:center}
.ab-root .ab-row>.ab-ctl:has(.ab-setting-actions){justify-content:flex-end}
.ab-root .ab-setting-actions{align-items:center}
@media(max-width:760px){
  .ab-root .ab-chat-settings .ab-grp-row>.ab-row,.ab-root .ab-card .ab-row{display:flex;flex-direction:column;align-items:stretch;gap:7px;text-align:left}
  .ab-root .ab-card .ab-row>.ab-label{flex:0 0 auto;width:100%;align-self:stretch;box-sizing:border-box;text-align:left}
  .ab-root .ab-chat-settings .ab-grp-row>.ab-row>.ab-ctl,.ab-root .ab-card .ab-row>.ab-ctl{width:100%;flex:none;align-self:stretch;justify-content:flex-start}
  .ab-root .ab-card .ab-row .ab-setting-actions{width:100%;justify-content:space-between}
  .ab-root .ab-card>.ab-flex>.ab-setting-actions{width:auto;margin-left:auto;flex:none}
}

.ab-root .ab-brand{display:flex;align-items:center;gap:10px;font-size:20px;letter-spacing:-.04em}
.ab-brand svg{box-sizing:content-box;padding:6px;border-radius:12px;background:var(--ab-accent-wash);color:var(--ab-sea)}
.ab-root .ab-content{container:ab-content / inline-size}
.ab-root .ab-card{border-radius:16px;box-shadow:0 2px 8px color-mix(in srgb,var(--ab-ink) 4%,transparent)}
.ab-root .ab-card>h3{letter-spacing:-.02em}
.ab-root .ab-tree-head svg:first-child{stroke:var(--ab-sea)}
.ab-root .ab-tree-item[aria-current=page]{color:var(--ab-deep);background:var(--ab-accent-wash);border-color:transparent}
.ab-root .ab-preference-rows{display:grid}
.ab-root .ab-preference-rows>.ab-row{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);align-items:center;gap:12px 22px;padding:14px 0}
.ab-root .ab-preference-rows>.ab-row>.ab-label{padding:0;min-width:0;width:auto}
.ab-root .ab-preference-rows .ab-label small{max-width:none;line-height:1.55}
.ab-root .ab-preference-rows>.ab-row>.ab-ctl{min-width:0;width:auto;justify-content:flex-end;gap:7px}
.ab-root .ab-stat{background:var(--ab-card-2);border-color:transparent;box-shadow:none}
.ab-memory-stats{grid-template-columns:repeat(3,minmax(0,1fr))}
@container ab-content (max-width:520px){
  .ab-root .ab-memory-stats{grid-template-columns:repeat(2,minmax(0,1fr))}
  .ab-memory-stats>.ab-stat:last-child{grid-column:1/-1;display:flex;align-items:baseline;justify-content:space-between;gap:8px}
  .ab-memory-stats>.ab-stat:last-child .l{order:-1}
}
.ab-root .ab-stat .n{color:var(--ab-deep)}
@container ab-content (max-width:720px){
  .ab-root .ab-preference-rows>.ab-row{grid-template-columns:minmax(0,1fr);gap:8px}
  .ab-root .ab-preference-rows>.ab-row>.ab-ctl{justify-content:flex-start}
}
.ab-schema-find{display:flex;align-items:center;gap:12px;margin:12px 0}
.ab-schema-find input.ab-input{width:min(100%,24rem);min-width:0}
.ab-schema-find small{color:var(--ab-sub);white-space:nowrap}
.ab-schema-form>.ab-row{
  display:grid;grid-template-columns:minmax(12rem,1fr) minmax(0,1.4fr);
  align-items:center;column-gap:clamp(16px,3cqw,40px)
}
.ab-root .ab-schema-form>.ab-row>.ab-label{padding-top:0;min-width:0}
.ab-schema-form>.ab-row>.ab-label small{max-width:none}
.ab-root .ab-schema-form>.ab-row>.ab-ctl{justify-content:flex-end;justify-self:stretch;width:auto;min-width:0}
.ab-schema-form .ab-ctl>.ab-setting-actions:has(>:is(.ab-input,.ab-textarea)){
  flex:1;max-width:34rem
}
.ab-schema-form .ab-ctl>.ab-setting-actions>:is(.ab-input,.ab-textarea){width:100%;max-width:none;box-sizing:border-box}
.ab-schema-form .ab-ctl>.ab-setting-actions>input[type=number]{width:min(100%,9rem);margin-inline-start:auto}
.ab-root .ab-row:has(>.ab-ctl>.ab-setting-actions>:is(.ab-schema-list,.ab-schema-table,.ab-schema-object)){
  display:grid;grid-template-columns:minmax(0,1fr);gap:10px;align-items:start;position:relative
}
.ab-root .ab-row:has(>.ab-ctl>.ab-setting-actions>:is(.ab-schema-list,.ab-schema-table,.ab-schema-object))>.ab-label{
  width:auto;padding:0 40px 0 0
}
.ab-root .ab-row:has(>.ab-ctl>.ab-setting-actions>:is(.ab-schema-list,.ab-schema-table,.ab-schema-object))>.ab-label small{max-width:none}
.ab-root .ab-ctl>.ab-setting-actions:has(>:is(.ab-schema-list,.ab-schema-table,.ab-schema-object)){display:block;width:100%;max-width:none}
.ab-ctl>.ab-setting-actions:has(>:is(.ab-schema-list,.ab-schema-table,.ab-schema-object))>.ab-field-reset{position:absolute;inset:8px 0 auto auto}
.ab-schema-list,.ab-schema-object{display:grid;gap:6px;min-width:0}
.ab-schema-list>.ab-btn{justify-self:start;color:var(--ab-deep);margin-top:2px}
.ab-schema-item{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:4px}
.ab-root .ab-schema-item>.ab-setting-actions{display:flex;min-width:0;width:100%;max-width:none;gap:4px}
.ab-schema-item>.ab-setting-actions>:first-child{flex:1;min-width:0}
.ab-root .ab-schema-item :is(.ab-input,.ab-textarea){width:100%;max-width:none;box-sizing:border-box!important}
.ab-schema-item textarea{font-family:ui-monospace,Consolas,monospace;overflow-wrap:anywhere;white-space:pre-wrap}
.ab-schema-remove{border:0;border-radius:8px;background:transparent;color:var(--ab-sub);min-width:30px;min-height:32px;font:inherit;font-size:20px;line-height:1;cursor:pointer}
.ab-schema-remove:hover,.ab-schema-remove:focus-visible{background:var(--ab-card-2);color:var(--ab-err)}
.ab-persona{grid-template-columns:minmax(160px,220px) minmax(0,1fr)}
.ab-persona>*{min-width:0}
@container ab-content (max-width:720px){
  .ab-persona{grid-template-columns:minmax(0,1fr)}
  .ab-root .ab-schema-form>.ab-row{display:grid;grid-template-columns:minmax(0,1fr);gap:8px}
  .ab-root .ab-schema-form>.ab-row>.ab-ctl{justify-content:flex-start}
  .ab-root .ab-schema-form .ab-ctl>.ab-setting-actions:has(>:is(.ab-input,.ab-textarea)){max-width:none}
  .ab-root .ab-schema-form .ab-ctl>.ab-setting-actions>input[type=number]{margin-inline-start:0}
  .ab-root .ab-row:has(>.ab-ctl>.ab-setting-actions:only-child>.ab-switch):not(:has(.ab-label small)),
  .ab-root .ab-schema-form>.ab-row:has(>.ab-ctl>.ab-setting-actions:only-child>.ab-switch){
    display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px
  }
  .ab-root .ab-row>.ab-ctl:has(>.ab-setting-actions~*)>.ab-setting-actions{width:auto;max-width:100%;justify-content:flex-start}
  .ab-root .ab-row>.ab-ctl>.ab-seg,.ab-root .ab-row>.ab-ctl>.ab-setting-actions>.ab-seg{
    display:flex;flex-wrap:wrap;gap:4px;border:0;overflow:visible
  }
  .ab-root .ab-row .ab-seg button{white-space:nowrap;border:1px solid var(--ab-hair);border-radius:7px;padding:6px 9px}
  .ab-root .ab-ctl:has(>.ab-setting-actions~.ab-setting-actions) input.ab-input.sm[type=number]{width:4.2rem}
}
${appearanceCss}
.ab-root .ab-btn.primary,.ab-root .ab-calendar-grid button[data-boundary=true],.ab-root .ab-pm-face{color:light-dark(white,#16202b)}
.ab-dialog{box-sizing:border-box;width:min(92vw,440px);padding:22px;color:var(--ab-ink);background:var(--ab-card);border:1px solid var(--ab-hair);border-radius:16px;box-shadow:0 14px 60px #18132238;max-height:85dvh}
.ab-dialog::backdrop{background:#16132166}
.ab-dialog h3,.ab-dialog p{margin:0 0 14px}
.ab-dialog p{white-space:pre-line;overflow-wrap:anywhere;color:var(--ab-sub);line-height:1.6}
.ab-dialog label,.ab-dialog-actions{display:flex;align-items:center;gap:8px}
.ab-dialog-actions{margin-top:20px;justify-content:flex-end;flex-wrap:wrap}
.ab-palettes{display:grid;grid-template-columns:repeat(auto-fit,minmax(90px,1fr));gap:8px;max-width:780px}
.ab-palettes button{border:1px solid var(--ab-hair);border-radius:12px;background:var(--ab-card);color:var(--ab-ink);padding:8px;font:inherit;cursor:pointer}
.ab-palettes button[aria-pressed=true]{outline:2px solid var(--ab-sea);outline-offset:-2px}
.ab-palettes i{display:grid;place-items:center;height:36px;border-radius:7px;margin-bottom:5px}
.ab-palettes b{display:block;width:22px;height:8px;border-radius:8px}
.ab-root .ab-tree-list{margin-inline-start:10px}
.ab-plugin-controls .ab-btn,.ab-plugin-controls label{min-height:34px}
.ab-root .ab-content details>summary:before{display:none}
.ab-root .ab-wide-options>.ab-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:14px;align-items:center}
.ab-root .ab-wide-options>.ab-row>.ab-label{width:auto;min-width:0;padding:0}
.ab-root .ab-wide-options>.ab-row>.ab-label small{max-width:none}
.ab-root .ab-wide-options>.ab-row>.ab-ctl{width:auto;justify-self:end}
@container ab-content (min-width:721px){
  .ab-root .ab-card>.ab-row:has(>.ab-ctl>.ab-setting-actions>:is(.ab-switch,.ab-input,.ab-slider,.ab-textarea))>.ab-label{
    flex:1 1 54%;width:auto;min-width:0;padding-top:0
  }
  .ab-root .ab-card>.ab-row:has(>.ab-ctl>.ab-setting-actions)>.ab-label small{max-width:none}
  .ab-root .ab-card>.ab-row:has(>.ab-ctl>.ab-setting-actions>:is(.ab-switch,.ab-input,.ab-slider,.ab-textarea))>.ab-ctl{
    flex:1 1 40%;justify-content:flex-end
  }
}
.ab-mood-options{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:0 24px}
.ab-root .ab-mood-options>.ab-row{display:grid;grid-template-columns:minmax(0,1fr);align-content:start;gap:9px;padding-block:14px}
.ab-root .ab-mood-options>.ab-row>.ab-label,.ab-root .ab-mood-options>.ab-row>.ab-ctl{width:auto;min-width:0;padding:0;justify-content:flex-start;align-self:start}
.ab-root .ab-mood-options .ab-label small{max-width:100%}
.ab-module-directory{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.ab-module-directory>code{flex:1 1 20rem;overflow-wrap:anywhere;min-width:0}
@container ab-content (max-width:650px){
  .ab-module-directory>code{flex-basis:100%}
}
.ab-identity-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.3fr) minmax(0,1fr) auto;align-items:center;gap:14px;padding:12px 0;border-top:1px solid var(--ab-hair)}
.ab-identity-row small{color:var(--ab-sub);overflow-wrap:anywhere}
@container ab-content (max-width:650px){
 .ab-identity-row{grid-template-columns:minmax(0,1fr) auto;gap:4px 10px}
 .ab-identity-row small{grid-column:1}
 .ab-identity-row button{grid-column:2;grid-row:1/4}
}
.ab-route-rail .ab-runtime{position:static;inset:auto;margin-top:auto;display:grid;place-items:center}
.ab-route-rail:has(.ab-runtime) button[data-rail=logs]{margin-top:0}
.ab-root .ab-route-rail .ab-runtime>button{display:flex;align-items:center;justify-content:center;gap:4px;color:var(--ab-sub);background:var(--ab-card-2);border:1px solid var(--ab-hair);padding:0;min-height:34px}
.ab-runtime-pop[popover]{position:fixed;inset:auto;margin:0;width:min(280px,85vw);max-height:min(60dvh,440px);color:var(--ab-ink);overflow:auto}
.ab-media-nav{margin-top:6px;border-inline-start:1px solid var(--ab-hair);padding-inline-start:8px}
.ab-media-nav h3{font-size:12px;font-weight:600;color:var(--ab-sub);margin:8px}
.ab-root .ab-sticker-preferences>.ab-row:has(.ab-choices){display:grid;grid-template-columns:minmax(0,1fr);gap:8px;align-items:start}
.ab-root .ab-sticker-preferences>.ab-row:has(.ab-choices) :is(.ab-ctl,.ab-setting-actions,.ab-choices){width:100%;max-width:none;min-width:0;box-sizing:border-box}
.ab-root .ab-sticker-preferences .ab-choices{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.ab-root .ab-sticker-mode{width:100%;min-width:0}
.ab-root .ab-sticker-mode .ab-setting-actions{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:6px}
.ab-root .ab-sticker-mode>small{display:block;margin-top:8px}
.ab-root .ab-sticker-preferences .ab-choice{width:100%;max-width:none;min-width:0;min-height:42px;text-align:center;padding:5px 3px}
.ab-root .ab-sticker-mode .ab-choice b{display:block}
@container ab-content (max-width:540px){.ab-root .ab-sticker-mode .ab-choices{gap:3px}.ab-root .ab-sticker-mode .ab-choice{font-size:12px}}
.ab-root .ab-plugin-controls>label,.ab-root .ab-plugin-controls>.ab-reset-picker{padding-inline:10px;background:var(--ab-card);border:1px solid var(--ab-hair-2);border-radius:10px;min-height:38px;font-weight:650}
.ab-root .ab-plugin-controls>label:has([aria-checked=true]){background:var(--ab-accent-wash);border-color:var(--ab-sea);color:var(--ab-deep)}
.ab-root .ab-plugin-controls>.ab-btn.primary{min-height:38px;font-weight:650;padding-inline:15px}
.ab-content :is(input,textarea,select,.ab-sel-btn)[data-empty]:where(:not([type=checkbox],[type=radio],[type=range])){background-image:linear-gradient(var(--ab-hair-2),var(--ab-hair-2));background-size:12px 1px;background-position:center;background-repeat:no-repeat}
.ab-content :is(input,textarea)[data-empty][placeholder]:not([placeholder=""]),.ab-content .ab-sel-btn[data-empty]{background-position:right 2rem center}
.ab-content :is(input:not([type]),input[type=text],input[type=url],input[type=password],input[type=search],input[type=email],textarea)[data-empty]{background-origin:content-box;background-size:100% 1px;background-position:center}
.ab-content :is(input,textarea)[data-empty]:placeholder-shown:not([placeholder=""]){background-position:center calc(50% + .55em)}
.ab-sticker-source{display:inline-flex;align-items:center;gap:.5rem;white-space:nowrap}
@media(max-width:600px){.ab-sticker-source{flex:1 0 auto;justify-content:space-between}.ab-sticker-preferences .ab-ctl:has(.ab-sticker-source){display:grid;grid-template-columns:1fr;justify-items:start}.ab-sticker-source{justify-content:start}}
.ab-root .ab-account-card{display:flex;align-items:center;gap:8px;flex-wrap:wrap;border:1px solid var(--ab-hair);border-radius:12px;padding:8px}
.ab-root .ab-account-card .ab-account{flex:1;border:none;box-shadow:none;padding:3px;min-width:min(100%,140px)}
@media(prefers-reduced-motion:reduce){
  .ab-root *,.ab-root *::before,.ab-root *::after,.ab-drawer::backdrop{animation:none!important;transition:none!important}
}

.ab-root:has(.ab-sandbox-frame) { overflow:hidden; padding-bottom:0 }
.ab-root:has(.ab-sandbox-frame) .ab-wrap { height:100%; min-height:0; box-sizing:border-box }
.ab-root:has(.ab-sandbox-frame) .ab-content { flex:1; min-height:0; overflow:hidden; padding-bottom:8px }
.ab-root:has(.ab-sandbox-frame) .ab-view { flex:1 1 0; min-height:0 }

.ab-root .ab-sel-pop[popover]{
  position:fixed;inset:auto;margin:0;box-sizing:border-box;width:max-content;
  max-width:min(38rem,calc(100vw - 16px));overflow:auto;color:var(--ab-ink)
}
.ab-sel-label{word-break:normal;overflow-wrap:anywhere;text-wrap:pretty}
.ab-sel-pop .tx{min-width:0;overflow-wrap:anywhere;white-space:normal}
.ab-satori-account{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:8px}
/* Size the text track from its contents. Leave room for editors, while small
   controls only claim their intrinsic width. Reset on each row for nested forms. */
.ab-row{--ab-setting-columns:fit-content(65%) minmax(0,1fr)}
@container ab-content (min-width:680px){
  .ab-row:where(:has(>.ab-label + .ab-ctl)){display:grid;grid-template-columns:var(--ab-setting-columns)}
}
.ab-row:has(>.ab-ctl>:is(.ab-switch,.ab-range):only-child),
.ab-row:has(>.ab-ctl>.ab-setting-actions:only-child>:is(.ab-switch,.ab-range):first-child){--ab-setting-columns:minmax(0,1fr) fit-content(50%)}
.ab-root .ab-row>.ab-label{min-width:0;text-align:left;align-self:start;padding-top:0;white-space:normal;overflow-wrap:anywhere}
.ab-root .ab-row>.ab-label>small{max-width:none;white-space:normal;overflow-wrap:anywhere}
.ab-root .ab-row>.ab-ctl{justify-content:flex-end;align-self:center;max-width:100%;box-sizing:border-box}
.ab-root .ab-row>.ab-ctl>.ab-flex{justify-content:flex-end;max-width:100%;min-width:0}
.ab-root .ab-row>.ab-ctl :is(.ab-input,.ab-sel,.ab-textarea){min-width:0;max-width:100%;box-sizing:border-box}
@media(min-width:761px){
  .ab-root .ab-card>.ab-row:not(:has(.ab-schema-array,.ab-schema-list,.ab-schema-object,.ab-schema-table,.ab-choices)){display:grid;grid-template-columns:var(--ab-setting-columns);align-items:center}
  .ab-root .ab-card>.ab-row>.ab-label{width:auto}
}
@media(max-width:760px){
  .ab-root .ab-card .ab-row>.ab-ctl{justify-content:flex-end}
  .ab-bot-list .ab-list-row{flex-wrap:wrap;gap:8px}
  .ab-bot-list .ab-list-main{flex:1 1 calc(100% - 30px);overflow-wrap:anywhere}
  .ab-bot-list .ab-flex{max-width:100%;flex-wrap:wrap}
  .ab-bot-list .ab-input{max-width:100%;box-sizing:border-box}
}


.ab-proactive-presets{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(165px,100%),1fr));gap:8px;margin:12px 0}
.ab-proactive-presets button,.ab-proactive-contacts label{color:var(--ab-ink);background:var(--ab-card);border:1px solid var(--ab-line);border-radius:10px;padding:9px 12px;text-align:start;cursor:pointer}
.ab-proactive-presets button{display:grid;gap:3px;font:inherit}
.ab-proactive-presets button[aria-pressed=true]{border-color:var(--ab-sea);background:var(--ab-accent-wash)}
.ab-proactive-presets small{color:var(--ab-sub)}
.ab-proactive-contacts{display:flex;gap:8px;flex-wrap:wrap}
.ab-proactive-contacts label{display:inline-flex;align-items:center;gap:8px;overflow-wrap:anywhere}
@media(min-width:880px){
  .ab-root .ab-proactive-timing .ab-row{grid-template-columns:minmax(220px,.9fr) minmax(280px,1fr);gap:24px}
  .ab-root .ab-proactive-timing .ab-row>.ab-ctl{justify-content:flex-start}
}

/* A setting has one reading column and one control edge. Compact switches
   reserve only their actual width, even inside a narrow desktop host. */
.ab-root{--ab-field-width:20rem}
.ab-root .ab-directory>.ab-pinned{margin-bottom:-5px}
.ab-root .ab-model-fetch{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px;width:min(100%,calc(var(--ab-field-width) + 7rem))}
.ab-root .ab-model-fetch .ab-setting-actions,.ab-root .ab-model-fetch input{width:100%;min-width:0;max-width:100%}
.ab-root .ab-model-fetch .ab-setting-actions{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px}
.ab-link-field{display:flex;align-items:center;gap:5px;min-width:0;flex:1}
.ab-root .ab-link-field>.ab-input{flex:1;min-width:0;width:100%}
.ab-link-field a{color:var(--ab-sea);padding:4px;text-decoration:none}
.ab-root .ab-ctl>.ab-setting-actions:has(>.ab-link-field){width:min(100%,calc(var(--ab-field-width) + 2rem));gap:6px}
.ab-root .ab-account-name small{overflow-wrap:anywhere;white-space:normal}
.ab-root .ab-proactive-timing .ab-row>.ab-ctl{justify-content:flex-end}

.ab-root .ab-card .ab-row:has(>.ab-ctl>.ab-switch:only-child),
.ab-root .ab-card .ab-row:has(>.ab-ctl>.ab-setting-actions:only-child>.ab-switch:first-child){
  display:grid;grid-template-columns:minmax(0,1fr) max-content;gap:4px 16px;align-items:center
}
.ab-root .ab-card .ab-row:has(>.ab-ctl :is(.ab-switch))>.ab-label{width:auto;min-width:0}
.ab-root .ab-card .ab-row:has(>.ab-ctl>.ab-setting-actions:only-child>.ab-switch:first-child)>.ab-label small{max-width:none}
.ab-root .ab-card .ab-row>.ab-ctl:has(>.ab-switch:only-child),
.ab-root .ab-card .ab-row>.ab-ctl:has(>.ab-setting-actions:only-child>.ab-switch:first-child){
  justify-self:end;width:auto;align-self:center
}
.ab-root .ab-card .ab-ctl>.ab-setting-actions:has(>.ab-switch:first-child){width:auto;justify-content:flex-end;gap:6px}
.ab-root .ab-row>.ab-ctl>.ab-setting-actions:only-child:has(>:is(input.ab-input:not([type=number]):not([type=time]),.ab-sel,.ab-textarea):first-child){
  display:flex;width:min(100%,calc(var(--ab-field-width) + 2rem));max-width:100%;gap:6px
}
.ab-root .ab-row>.ab-ctl>.ab-setting-actions:only-child>:is(input.ab-input:not([type=number]):not([type=time]),.ab-sel,.ab-textarea):first-child{
  width:var(--ab-field-width);min-width:0;flex:1 1 auto
}
.ab-root .ab-row>.ab-ctl>:is(.ab-sel,input.ab-input:not([type=number]):not([type=time])):only-child{width:min(100%,var(--ab-field-width))}
.ab-root .ab-setting-actions>.ab-field-reset{flex:none}
.ab-root :where(.ab-card:not(.ab-sticker-preferences)) .ab-choices{grid-template-columns:repeat(auto-fit,minmax(min(100%,10rem),1fr))}
.ab-root .ab-choice{min-width:0;overflow-wrap:anywhere}
.ab-root .ab-row>.ab-label b,.ab-root .ab-choice b{text-wrap:pretty}
@container ab-content (max-width:640px){
  .ab-root .ab-card .ab-row:has(>.ab-ctl>.ab-setting-actions:only-child>.ab-switch:first-child)>.ab-label{display:contents}
  .ab-root .ab-card .ab-row:has(>.ab-ctl>.ab-setting-actions:only-child>.ab-switch:first-child)>.ab-label b{grid-column:1;grid-row:1;align-self:center}
  .ab-root .ab-card .ab-row:has(>.ab-ctl>.ab-setting-actions:only-child>.ab-switch:first-child)>.ab-label small{grid-column:1/-1;grid-row:2;margin:0}
  .ab-root .ab-card .ab-row>.ab-ctl:has(>.ab-setting-actions:only-child>.ab-switch:first-child){grid-column:2;grid-row:1}
}
.ab-root .ab-owner-bindings{width:min(100%,42rem)}
.ab-root .ab-owner-bindings>.ab-flex{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr) auto;gap:8px}
.ab-root .ab-owner-bindings>.ab-flex>:is(.ab-sel,.ab-input){width:100%;min-width:0}
.ab-root .ab-owner-bindings>.ab-btn{justify-self:start}
@container ab-content (max-width:560px){
  .ab-root .ab-owner-bindings>.ab-flex{grid-template-columns:minmax(0,1fr) auto}
  .ab-owner-bindings .ab-sel{grid-column:1/-1}
}
.ab-root .ab-radio-options{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(8rem,100%),1fr));gap:6px;width:min(100%,32rem)}
.ab-root .ab-radio-options .ab-radio-option{display:flex;align-items:center;gap:8px;min-width:0;padding:7px 10px}
.ab-root .ab-provider-footer,.ab-root .ab-log-toolbar{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.ab-root .ab-provider-footer{justify-content:space-between;margin-top:10px}
.ab-root .ab-log-toolbar{margin:12px 0 16px}
.ab-root .ab-sticker-sources{border-inline-start:2px solid var(--ab-line);padding-inline-start:16px;margin:0 0 12px 4px}
.ab-root .ab-sticker-sources>.ab-row{padding-block:8px}
.ab-root .ab-tool-entry>summary{background:transparent;color:var(--ab-ink)}
.ab-root .ab-schema-heading{font-size:1rem;margin:22px 0 5px;color:var(--ab-ink)}
.ab-root .ab-module-actions>summary{cursor:pointer;color:var(--ab-sub);padding:6px 8px;border-radius:8px;list-style-position:inside}
.ab-root .ab-module-actions>div{padding:6px 8px}
.ab-root .ab-plugin-more{position:relative}
.ab-root .ab-plugin-more>summary{box-sizing:border-box;height:100%;min-height:38px;margin:0;border:1px solid var(--ab-hair-2);background:var(--ab-card);color:var(--ab-sub)}
.ab-root .ab-plugin-more>.ab-reset-options{width:max-content;min-width:8rem;margin-top:4px}
.ab-root .ab-path-settings>.ab-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.35fr);gap:8px 18px}
.ab-root .ab-path-settings>.ab-row>.ab-ctl,.ab-root .ab-path-settings .ab-ctl>.ab-flex,.ab-root .ab-path-settings .ab-ctl>.ab-setting-actions:only-child{width:100%}
.ab-root .ab-path-settings .ab-ctl .ab-input{flex:1;min-width:0}
.ab-root .ab-path-settings .ab-ctl button{flex:none}
.ab-root .ab-path-settings .ab-muted{overflow-wrap:anywhere}
@container ab-content (max-width:640px){
 .ab-root .ab-path-settings>.ab-row{grid-template-columns:minmax(0,1fr)}
 .ab-root .ab-path-settings .ab-ctl>.ab-flex{display:grid;grid-template-columns:minmax(0,1fr) auto}
}
.ab-root .ab-people-query,.ab-root .ab-people-add{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center}
.ab-root .ab-people-query>.ab-input{width:100%;grid-column:1/-1}
.ab-root .ab-people-add{border-top:1px solid var(--ab-line);padding-top:12px;margin-top:12px;grid-template-columns:minmax(0,1fr) auto auto}
.ab-root .ab-people-add>.ab-input{width:100%;min-width:0!important}
@container ab-content (max-width:680px){.ab-root .ab-people-add{grid-template-columns:1fr 1fr}.ab-root .ab-people-add input{grid-column:1/-1}}
.ab-root .ab-security :is(.ab-desc,.ab-note,.ab-muted.ab-small){max-inline-size:72ch;overflow-wrap:anywhere;line-height:1.65}
.ab-root .ab-backup-form .ab-flex:has(>.ab-backup-field){display:flex;flex-direction:column;gap:8px;align-items:stretch}
.ab-root .ab-backup-field{display:grid;grid-template-columns:minmax(8rem,.65fr) minmax(0,1.4fr);gap:12px;align-items:center;max-width:56rem}
.ab-root .ab-backup-field>.ab-input{width:100%}
@container ab-content (max-width:580px){.ab-root .ab-backup-field{grid-template-columns:1fr;gap:4px}}
.ab-root .ab-parameter-heading{display:grid;gap:4px;margin:14px 0 8px}
.ab-parameter-heading small{color:var(--ab-sub);line-height:1.55}
.ab-root .ab-parameter-pair{display:grid;grid-template-columns:minmax(6rem,.65fr) minmax(0,1.35fr) auto;gap:6px;margin-bottom:6px}
.ab-root .ab-parameter-pair input{width:100%;min-width:0}
.ab-root .ab-view .ab-row:has(>.ab-ctl textarea.wide){grid-template-columns:minmax(12rem,.7fr) minmax(0,1.3fr)}
.ab-root .ab-view .ab-row>.ab-ctl>.ab-setting-actions:only-child:has(>textarea.wide){width:100%;max-width:none}
.ab-root .ab-view .ab-row .ab-ctl textarea.wide{width:100%;min-height:5.2em}
@container ab-content (max-width:640px){.ab-root .ab-view .ab-row:has(>.ab-ctl textarea.wide){grid-template-columns:minmax(0,1fr)}.ab-root .ab-view .ab-row:has(textarea.wide)>.ab-ctl{width:100%}}
.ab-voice-service .ab-row:has(a[href*=volcengine]) .ab-ctl{display:grid;justify-items:end;gap:6px}
.ab-voice-service .ab-row:has(textarea) textarea{width:100%;max-width:100%;box-sizing:border-box}
.ab-root .ab-quantity{display:inline-flex;align-items:center;gap:4px;white-space:nowrap;color:var(--ab-sub)}
.ab-root .ab-quantity .ab-input{width:4.5rem}
.ab-root .ab-range{display:inline-flex;align-items:center;max-width:100%;min-width:0;gap:.55rem}
.ab-root .ab-range input[type=range]{min-width:0;flex:1}
.ab-root .ab-range output,.ab-root .ab-range .val{white-space:nowrap}
.ab-root .ab-timeline-filters{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,9rem),1fr));gap:8px;margin:8px 0 14px}
.ab-root .ab-timeline-filters .ab-select{width:100%;min-width:0}
.ab-root .ab-sel-btn:has(.ab-selected-identity){height:auto;min-height:44px}
.ab-root .ab-selected-identity{display:grid;gap:3px;min-width:0;text-align:start;white-space:normal;overflow-wrap:anywhere}
.ab-selected-identity small{color:var(--ab-sub);font-variant-numeric:tabular-nums}
.ab-root .ab-capabilities{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr));gap:8px;margin-block:10px}
.ab-root .ab-capabilities:empty{display:none}
.ab-root .ab-capabilities .ab-note{margin:0}
.ab-root .ab-capability-note ul{display:flex;flex-wrap:wrap;gap:2px 12px}
.ab-root .ab-more-icon{display:none}
@media(max-width:760px){.ab-root .ab-plugin-controls:has(>.ab-plugin-more){grid-template-columns:minmax(0,1fr) minmax(0,1fr) 40px}
.ab-root .ab-plugin-more>summary{display:grid;place-items:center;padding:0;list-style:none;font-size:0}
.ab-root .ab-plugin-more>summary::after,.ab-root .ab-more-label{display:none}
.ab-root .ab-plugin-more>summary{display:flex;align-items:center;justify-content:center}
.ab-root .ab-more-icon{display:inline;font-size:14px;letter-spacing:1px}
.ab-root .ab-plugin-controls:has(>.ab-plugin-more)>.ab-reset-picker{padding-inline:3px}
.ab-root .ab-plugin-controls:has(>.ab-plugin-more) .ab-reset-picker>.ab-btn{white-space:normal;line-height:1.2}}
.ab-root .ab-schema-form .ab-row:has(textarea.wide)>.ab-ctl{width:100%;min-width:0}
.ab-root .ab-schema-form .ab-row:has(textarea.wide) .ab-textarea{width:100%;max-width:100%}
.ab-root .ab-registry-source{display:grid;justify-items:stretch;width:min(100%,38rem);min-width:0;gap:8px}
.ab-root .ab-registry-source :is(select,input){width:100%;min-width:0}
.ab-root .ab-row:has(.ab-registry-source)>.ab-ctl{width:100%}
.ab-root .ab-schema-form .ab-ctl>.ab-setting-actions:has(>.ab-radio-options){width:min(100%,calc(var(--ab-field-width) + 2rem));max-width:none}
.ab-root .ab-radio-options{flex:1;min-width:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,7rem),1fr));gap:5px}
.ab-root .ab-radio-options .ab-radio-option{display:flex;align-items:center;gap:6px;min-width:0;padding:6px 8px;border:1px solid var(--ab-hair-2);border-radius:8px;line-height:1.35}
.ab-root .ab-radio-option:has(input:checked){border-color:var(--ab-sea);background:var(--ab-accent-wash)}
.ab-root .ab-radio-option input{margin:0;flex:none}
.ab-root .ab-view{align-self:stretch;width:100%;box-sizing:border-box}
.ab-root .ab-song-install-actions{display:flex;align-items:center;gap:8px 12px;margin-top:12px;flex-wrap:wrap}
.ab-root .ab-song-install-actions .ab-muted{min-width:0;overflow-wrap:anywhere}
.ab-root .ab-check small{margin-inline-start:4px;color:var(--ab-sub)}
.ab-root .ab-group-permission-block{border-top:1px solid var(--ab-hair);padding-block:10px}
.ab-root .ab-group-permission-block>summary{cursor:pointer;font-weight:600;margin-bottom:6px}
.ab-root .ab-radio-options:has(>:nth-child(3):last-child){grid-template-columns:repeat(3,minmax(0,1fr))}
@container ab-content (max-width:360px){.ab-root .ab-radio-options:has(>:nth-child(3):last-child){grid-template-columns:minmax(0,1fr)}}
@container ab-content (max-width:640px){
 .ab-root .ab-command-list,.ab-root .ab-command-list tbody{display:block;width:100%}
 .ab-root .ab-command-list tr{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:4px 10px;padding-block:9px;border-bottom:1px solid var(--ab-hair)}
 .ab-root .ab-command-list td{padding:0;border:0;min-width:0;white-space:normal!important;overflow-wrap:anywhere}
 .ab-root .ab-command-list td:nth-child(2){grid-column:1/-1;grid-row:2}
 .ab-root .ab-command-list td:last-child{grid-column:2;grid-row:1}
}
.ab-song-parts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:0 24px;padding:0;margin:12px 0;list-style:none}
.ab-song-part{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px;padding:9px 0;border-bottom:1px solid var(--ab-line)}
.ab-song-part b,.ab-song-part small{display:block;overflow-wrap:anywhere}
.ab-song-part small{color:var(--ab-sub)}
.ab-part-state{white-space:nowrap;font-size:.82em;color:var(--ab-sub)}
.ab-part-state.ready{color:var(--ab-ok)}
.ab-song-install-actions code{word-break:break-all}
.ab-root .ab-label small,.ab-root .ab-card-desc{text-wrap:pretty}
@container ab-content (min-width:680px){
  .ab-root .ab-card.ab-schema-form>.ab-row:has(>.ab-ctl):where(:not(:has(.ab-schema-list,.ab-schema-table,.ab-schema-object))){display:grid;grid-template-columns:var(--ab-setting-columns);align-items:center;gap:14px}
  .ab-root .ab-card.ab-schema-form>.ab-row>.ab-ctl{width:100%;justify-self:stretch!important;justify-content:flex-end!important}
  .ab-root .ab-card.ab-schema-form .ab-ctl>.ab-setting-actions:has(>input:is([type=time],[type=number])){width:auto;justify-content:flex-start;margin-inline-start:0}
  .ab-root .ab-card.ab-schema-form .ab-setting-actions>input[type=number]{width:8rem;margin:0}
}
.ab-root .ab-schema-form .ab-setting-actions>input[type=time]{width:7rem;max-width:100%;flex:0 1 auto}
.ab-root .ab-note.ab-service-ready{border-color:color-mix(in srgb,var(--ab-ok) 36%,transparent);background:color-mix(in srgb,var(--ab-ok) 8%,var(--ab-card))}
.ab-root .ab-note.ab-service-off{background:var(--ab-bg);border-color:var(--ab-line)}
.ab-root .ab-manager-uninstall{color:var(--ab-err);min-height:28px;padding-inline:6px}
.ab-root .ab-radio-options{grid-template-columns:repeat(auto-fit,minmax(min(100%,9.5rem),1fr))}
.ab-root .ab-sel-btn:has(.ab-selected-identity){display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px}
.ab-root .ab-capability-note code{display:inline-block;max-width:100%;vertical-align:baseline}
.ab-chip:has(.n){display:inline-flex;align-items:baseline;gap:.4em;white-space:nowrap}
.ab-root .ab-manager-uninstall:focus-visible{outline:2px solid var(--ab-err);outline-offset:2px}
.ab-skip-content{position:absolute;inset-inline-start:8px;top:8px;z-index:16;padding:8px 12px;background:var(--ab-card);color:var(--ab-sea);transform:translateY(-200%)}
.ab-skip-content:focus{transform:none}
.ab-root :is(a,button,input,textarea,select,summary):focus-visible{outline:2px solid var(--ab-sea);outline-offset:2px}
.ab-root .ab-label small{font-size:max(12px,.85em);line-height:1.6}
.ab-root .ab-sel-btn .chev{justify-self:end}
@container ab-content (min-width:481px) and (max-width:679px){
  .ab-root .ab-card.ab-schema-form>.ab-row:has(>.ab-ctl){grid-template-columns:minmax(0,1fr)!important;gap:6px}
  .ab-root .ab-card.ab-schema-form>.ab-row>.ab-label{display:block;grid-column:1;grid-row:auto}
  .ab-root .ab-card.ab-schema-form>.ab-row>.ab-ctl{justify-self:start!important;justify-content:flex-start!important;grid-column:1!important;grid-row:auto!important}
}
/* Built-in settings share a reading column and an aligned control column. */
@container ab-content (min-width:680px){
 .ab-root .ab-form-layout .ab-card .ab-row:has(>.ab-ctl){display:grid;grid-template-columns:var(--ab-setting-columns);gap:10px 14px}
 .ab-root .ab-form-layout .ab-card .ab-row>.ab-ctl{width:100%;justify-self:stretch!important;justify-content:flex-end!important}
 .ab-root .ab-form-layout .ab-row>.ab-label small{max-width:none;text-wrap:pretty}
 .ab-root .ab-form-layout .ab-card .ab-row>.ab-ctl>.ab-flex{justify-content:flex-start}
}
.ab-root .ab-choice small,.ab-root .ab-label small{text-wrap:pretty}
.ab-release-version{font-size: .85rem;color:var(--ab-sub);margin:6px 0 12px;font-variant-numeric:tabular-nums}
.ab-manager-more{position:relative}.ab-manager-more>summary{cursor:pointer;list-style:none;padding:5px 8px;color:var(--ab-sub)}
.ab-manager-more>button{position:absolute;z-index:3;right:0;top:100%;background:var(--ab-card);border:1px solid var(--ab-line);border-radius:8px;min-width:5em}
.ab-root .ab-tool-entry>summary{display:flex;align-items:baseline;justify-content:flex-start;gap:8px;flex-wrap:wrap}
.ab-root .ab-tool-entry>summary::before{content:'▸';color:var(--ab-sub)}.ab-root .ab-tool-entry[open]>summary::before{content:'▾'}
.ab-root .ab-tool-entry>summary span{margin:0}
@container ab-content (min-width:481px){
 .ab-root .ab-form-layout .ab-card .ab-row.ab-media-preference:has(>.ab-ctl){grid-template-columns:var(--ab-setting-columns);gap:4px 14px}
 .ab-root .ab-media-preference>.ab-label{display:contents}
 .ab-media-preference>.ab-label>b{grid-area:1/1;align-self:center}
 .ab-root .ab-media-preference>.ab-label>small{grid-area:2/1/auto/-1;max-width:none}
 .ab-root .ab-card .ab-media-preference>.ab-ctl{grid-area:1/2;justify-self:start!important;justify-content:flex-start!important}
}
.ab-root .ab-form-layout .ab-row .ab-switch.on,.ab-root .ab-schema-form .ab-row .ab-switch.on{background:color-mix(in srgb,var(--ab-sea) 72%,var(--ab-sub))}
.ab-face-map{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,9.25rem),1fr));gap:6px;max-height:260px;overflow:auto;padding-inline-end:4px}.ab-root .ab-face-map button{min-width:0}.ab-root .ab-sticker-preferences .ab-label small{max-width:none;text-wrap:pretty}
@container ab-content (min-width:481px) and (max-width:679px){.ab-root .ab-form-layout .ab-proactive-timing .ab-row{grid-template-columns:minmax(8rem,12rem) minmax(0,1fr);gap:12px}.ab-root .ab-form-layout .ab-proactive-timing .ab-ctl{justify-content:flex-start}}
.ab-root .ab-chip:has(>.n){display:inline-flex;align-items:center;column-gap:6px;white-space:nowrap}
.ab-root .ab-mod .acts{align-items:flex-start;gap:8px}.ab-root .ab-mod .acts>.ab-btn,.ab-root .ab-mod .acts>.ab-module-actions>summary{display:inline-flex;align-items:center;min-height:32px;height:auto;margin:0;padding:5px 10px;box-sizing:border-box;font-size:var(--ab-font-sm,13px);line-height:20px}
.ab-root .ab-schema-form .ab-ctl>.ab-setting-actions:has(>.ab-radio-options){width:100%}
@container ab-content (max-width:420px){.ab-root .ab-radio-options:has(>:nth-child(3):last-child){grid-template-columns:1fr}}
.ab-root .ab-card.ab-schema-form .ab-row>.ab-ctl>.ab-setting-actions:has(>input.ab-input:not([type=number]):not([type=time]),>textarea){flex:1 1 auto;max-width:none;width:100%}
.ab-root .ab-command-name{display:inline-block;white-space:nowrap;font-size:inherit;color:inherit}
.ab-root .ab-card.ab-schema-form .ab-row>.ab-ctl>.ab-setting-actions:has(>.ab-sel-compact){flex:0 1 12rem;max-width:12rem;width:100%}
@container ab-content (max-width:480px){
 .ab-root .ab-card.ab-schema-form>.ab-row:has(.ab-sel-compact){grid-template-columns:minmax(0,1fr) minmax(7rem,49%)!important;align-items:center;gap:10px}
 .ab-root .ab-card.ab-schema-form>.ab-row:has(.ab-sel-compact)>.ab-ctl{grid-column:2!important;grid-row:1!important;width:100%}
}
.ab-palette-swatch{background:var(--ab-accent-wash)}.ab-palette-swatch b{background:var(--ab-sea)}.ab-palettes button[aria-pressed=true] .ab-palette-swatch{position:relative}.ab-palettes button[aria-pressed=true] .ab-palette-swatch::after{content:"✓";position:absolute;right:6px;color:var(--ab-sea);font-weight:700}
.ab-root .ab-path-settings .ab-row .ab-ctl .ab-flex input.ab-workspace-destination{flex:0 1 32rem;width:min(100%,32rem);max-width:32rem}

.ab-database,.ab-database .ab-card{min-width:0}
.ab-db-workspace{display:grid;grid-template-columns:minmax(9rem,14rem) minmax(0,1fr);gap:14px;align-items:start}
.ab-db-nav{display:grid;gap:4px;background:var(--ab-card);border:1px solid var(--ab-hair);border-radius:14px;padding:12px;max-height:65vh;overflow:auto}
.ab-db-nav>b{padding:6px 10px}.ab-db-nav button{padding:9px 10px;text-align:start;border:0;border-radius:7px;color:inherit;background:transparent;font:inherit;overflow-wrap:anywhere;cursor:pointer}
.ab-db-nav button[aria-current]{background:var(--ab-foam);color:var(--ab-deep);font-weight:600}
.ab-db-table th input.ab-input{display:block;width:100%;min-width:5rem;margin-top:5px}
@media(max-width:760px){.ab-db-workspace{grid-template-columns:minmax(0,1fr)}.ab-db-nav{display:flex;align-items:center;overflow-x:auto}.ab-db-nav>*{flex:none}}
.ab-db-toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-block:4px 14px}
.ab-db-toolbar>.ab-sel{width:min(100%,14rem)}
.ab-root .ab-db-toolbar>.ab-input{width:min(100%,22rem)}
.ab-db-toolbar :is(.ab-input,.ab-sel-btn,.ab-btn){min-height:36px;box-sizing:border-box}
.ab-root .ab-db-toolbar :is(input,.ab-sel-btn)[data-empty]{background-image:none}
.ab-db-table{overflow-x:auto;max-width:100%;border:1px solid var(--ab-hair);border-radius:10px}
.ab-db-workspace>*,.ab-db-accounts>*{min-width:0}
.ab-db-table .ab-table{margin:0;width:100%;table-layout:fixed}
.ab-db-table td{height:2.5rem;overflow:hidden;text-overflow:ellipsis;box-sizing:border-box}
.ab-db-table .ab-db-cell,.ab-db-table .ab-db-cell-input{display:block;width:100%;min-width:0;height:2rem;box-sizing:border-box;font:inherit;color:inherit;text-align:start;padding:2px 5px;border:1px solid transparent;border-radius:4px;background:transparent}
.ab-db-table .ab-db-cell{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:text}
.ab-db-table .ab-db-cell:hover{background:var(--ab-foam)}
.ab-db-table .ab-db-cell-input{border-color:var(--ab-deep);background:var(--ab-card)}
.ab-db-table th{background:var(--ab-card-2);white-space:nowrap}
.ab-db-table td{white-space:nowrap}
.ab-db-table td>.ab-btn{padding:4px 8px}
.ab-db-pager{display:flex;align-items:center;gap:8px}
.ab-db-pager{margin-top:12px;justify-content:flex-end;font-variant-numeric:tabular-nums}
@container ab-content (max-width:540px){
  .ab-db-toolbar{display:grid;grid-template-columns:minmax(0,1fr) auto}
  .ab-db-toolbar>.ab-sel{grid-column:1/-1;width:100%}
  .ab-root .ab-db-toolbar>.ab-input{width:100%}
  .ab-db-toolbar>.ab-input:last-child{grid-column:1/-1}
}
${redesignCss}
`
