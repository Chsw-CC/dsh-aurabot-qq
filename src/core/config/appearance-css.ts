export const appearanceCss = `
.ab-root,.ab-palette-swatch{
  --ab-bg:light-dark(#f6f4fb,#171b25);
  --ab-canvas:var(--ab-bg);
  --ab-card:light-dark(#fff,#232836);
  --ab-card-2:light-dark(#f5f7fa,#2a3040);
  --ab-ink:light-dark(#3d3951,#e2e7f2);
  --ab-text:var(--ab-ink);
  --ab-sub:light-dark(#645c72,#b3bdd1);
  --ab-dim:light-dark(#70697b,#99a7c0);
  --ab-sea:light-dark(#7451a7,#67d3ff);
  --ab-deep:light-dark(#60418f,#a5e5fa);
  --ab-accent-wash:light-dark(#eee7fa,#193c50);
  --ab-rail:var(--ab-card);
  --ab-hair:light-dark(#e3deeb,#384253);
  --ab-hair-2:light-dark(#cfc6dc,#546177);
  --ab-line:var(--ab-hair);
  --ab-line-2:var(--ab-hair-2);
}
.ab-root[data-mode=light]{color-scheme:light}
.ab-root[data-mode=dark]{color-scheme:dark}
.ab-root[data-mode=auto]{color-scheme:light dark}
:is(.ab-root,.ab-palette-swatch)[data-palette=ink]{
  --ab-bg:light-dark(#f4f2ee,#121615);--ab-card:light-dark(#fff,#1b2120);--ab-card-2:light-dark(#ece9e3,#232a29);
  --ab-hair:light-dark(#dedad2,#2e3736);--ab-hair-2:light-dark(#bcb9b1,#52605c);
  --ab-ink:light-dark(#1e2b2a,#e6ecea);--ab-sub:light-dark(#5d6866,#9aa7a4);--ab-dim:var(--ab-sub);
  --ab-sea:light-dark(#0b7a80,#4cc3c4);--ab-accent-wash:light-dark(#ddf0ef,#163a3a);
  --ab-ok:light-dark(#2f7d4f,#5cc489);--ab-warn:light-dark(#a35f00,#e8a13a);--ab-err:light-dark(#b3261e,#f2766b);
}
.ab-root[data-palette=ink] .ab-spin{border-top-color:light-dark(#d98a1e,#f0a847)}
:is(.ab-root,.ab-palette-swatch)[data-palette=rose]{--ab-sea:light-dark(#a43f68,#f2a8c2);--ab-accent-wash:light-dark(#fae7ef,#482c3e);--ab-bg:light-dark(#fbf5f7,#211920)}
:is(.ab-root,.ab-palette-swatch)[data-palette=sky]{--ab-sea:light-dark(#22678b,#81cbea);--ab-accent-wash:light-dark(#e0f1f8,#203c4b);--ab-bg:light-dark(#f2f7fa,#161e25)}
:is(.ab-root,.ab-palette-swatch)[data-palette=mint]{--ab-sea:light-dark(#277360,#92d1b8);--ab-accent-wash:light-dark(#e0f3e9,#253f35);--ab-bg:light-dark(#f2f8f5,#171f1c)}
:is(.ab-root,.ab-palette-swatch)[data-palette=amber]{--ab-sea:light-dark(#90551c,#eabd8e);--ab-accent-wash:light-dark(#f6ebdc,#44362a);--ab-bg:light-dark(#faf6f1,#221e1a)}
:is(.ab-root,.ab-palette-swatch)[data-palette=slate]{--ab-sea:light-dark(#525f75,#b6c6e1);--ab-accent-wash:light-dark(#e4e9f0,#333b4a);--ab-bg:light-dark(#f4f6f9,#1a1d24)}
.ab-root[data-palette]:not([data-palette=lilac]){--ab-deep:var(--ab-sea)}
`
