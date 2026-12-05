// 直到大地变成一颗酸橙 v2 (owner, 2026-12-02): in DIY mode, 确定自选编队 wears the 卫戍协议终端 theme like 确认本局信息 and
// 选择策略 — its screen is the one in that theme's bandDraft.js (the import map sends '/js/screens/bandDraft.js'
// there). Anything else the official module exports still comes from it; the ?lime query keeps the import map from
// sending that import back here. (An explicit export wins over `export *` for the same name.)
export * from '/js/screens/diySelection.js?lime=official';
export { DiySelectionScreen } from '/js/screens/bandDraft.js';
