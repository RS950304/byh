// 内联 SVG 图标。东西与属性是「无描边的水粉剪影」：两到三块平涂色，没有底板；奶白贴纸白边由 CSS 的 drop-shadow 叠出来（ui.css .sticker）。
// 按钮符号是单色线形（线宽 2，#4A2A22），嵌在黄铜圆钮里。美术圣经 10.1。正式图标交 Codex 出图后替换这里即可。

const svg = (body, vb = '0 0 48 48') => `<svg viewBox="${vb}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;

export const ITEM_ICONS = {
  // 铃兰：弯钩叶加垂下的小白铃
  bell: svg(`<path d="M22 44 C20 30 22 18 30 8 C26 20 26 32 27 44Z" fill="#3F8C4A"/>
    <path d="M14 44 C10 34 12 24 18 18 C17 28 19 36 22 44Z" fill="#5FA65A"/>
    <path d="M29 12 C35 13 38 17 38 21" stroke="#3F8C4A" stroke-width="2" fill="none"/>
    <circle cx="38" cy="24" r="4" fill="#FBF3E0"/><circle cx="33" cy="30" r="3.6" fill="#FBF3E0"/><circle cx="39" cy="33" r="3.2" fill="#FBF3E0"/>`),
  // 小松：分层三角
  pine: svg(`<rect x="22" y="38" width="4" height="7" fill="#6E4430"/>
    <path d="M24 4 L33 16 L28 16 L36 27 L30 27 L40 39 L8 39 L18 27 L12 27 L20 16 L15 16Z" fill="#25624A"/>
    <path d="M24 4 L33 16 L28 16 L36 27 L30 27 L40 39 L24 39Z" fill="#1E4D3A"/>`),
  // 蘑菇：两个圆顶
  shroom: svg(`<rect x="13" y="24" width="7" height="18" rx="3" fill="#EBDDBF"/><rect x="30" y="30" width="5" height="12" rx="2" fill="#EBDDBF"/>
    <path d="M4 26 C4 12 30 12 30 26Z" fill="#E0483A"/><path d="M24 32 C24 22 42 22 42 32Z" fill="#F0705A"/>
    <circle cx="12" cy="19" r="2.2" fill="#FBF3E0"/><circle cx="21" cy="21" r="1.8" fill="#FBF3E0"/><circle cx="33" cy="26" r="1.6" fill="#FBF3E0"/>`),
  // 苔石：矮圆包，顶上一抹苔
  stone: svg(`<path d="M4 40 C4 26 14 18 25 18 C37 18 45 27 45 40Z" fill="#9E9690"/>
    <path d="M26 40 C34 38 42 36 45 40Z" fill="#4A5778"/>
    <path d="M12 26 C17 19 30 17 38 24 C30 22 20 23 12 26Z" fill="#8FBF5A"/>`),
  // 小灯：方身尖顶，奶油光
  lamp: svg(`<rect x="22.5" y="34" width="3" height="11" fill="#B9802F"/>
    <path d="M24 4 L34 14 L14 14Z" fill="#B9802F"/><rect x="15" y="14" width="18" height="20" rx="2" fill="#B9802F"/>
    <rect x="18" y="17" width="12" height="14" rx="1.5" fill="#FFE08A"/><path d="M24 20 C27 24 27 27 24 29 C21 27 21 24 24 20Z" fill="#F08A3C"/>`),
  // 雪堆：歪的双峰，白加蓝影
  snow: svg(`<path d="M3 40 C3 26 12 18 20 22 C24 12 38 14 45 40Z" fill="#E4EDFB"/>
    <path d="M24 40 C30 34 38 30 45 40Z" fill="#8FA8E0"/><circle cx="16" cy="26" r="1.4" fill="#FFFFFF"/>`),
  // 水洼：豆形波纹
  pond: svg(`<path d="M4 32 C4 24 16 22 24 25 C32 22 44 23 44 31 C44 39 30 40 24 38 C16 41 4 40 4 32Z" fill="#3C9A96"/>
    <path d="M10 31 C16 28 22 30 26 30 M24 34 C30 32 34 33 38 32" stroke="#8FD9C9" stroke-width="2.2" fill="none" stroke-linecap="round"/>`),
  // 风车：斜杆加四瓣
  mill: svg(`<path d="M24 20 L19 46 L22 46 L26 20Z" fill="#EBDDBF"/>
    <path d="M24 18 L24 3 L33 11Z" fill="#5CC9B5"/><path d="M24 18 L39 18 L31 27Z" fill="#FBF3E0"/>
    <path d="M24 18 L24 33 L15 25Z" fill="#5CC9B5"/><path d="M24 18 L9 18 L17 9Z" fill="#FBF3E0"/>`),
  // 星星：直杆加五角
  star: svg(`<rect x="22.8" y="20" width="2.4" height="26" fill="#B9802F"/>
    <path d="M24 2 L28 12 L39 12.5 L30.5 19 L33.5 30 L24 24 L14.5 30 L17.5 19 L9 12.5 L20 12Z" fill="#F5C24B"/>
    <path d="M24 2 L28 12 L39 12.5 L30.5 19 L33.5 30 L24 24Z" fill="#FFE08A"/>`),
  // 礼物盒：方块加双环结
  gift: svg(`<rect x="8" y="20" width="32" height="24" rx="1.5" fill="#B98A55"/><rect x="21" y="20" width="6" height="24" fill="#E0483A"/>
    <rect x="6" y="16" width="36" height="7" rx="1.5" fill="#E0B884"/><rect x="21" y="16" width="6" height="7" fill="#E0483A"/>
    <path d="M24 16 C14 6 10 14 18 16Z M24 16 C34 6 38 14 30 16Z" fill="#E0483A"/>`),
};

/** 属性小图标（6.11 颜色语言）：光金色四角星芒、暖橙火苗、冷蓝白雪花、水青水滴、风薄荷卷线、石米灰圆包、生绿叶、藏朱红蝴蝶结 */
export const ATTR_ICONS = {
  light: svg(`<path d="M12 1 L14 10 L23 12 L14 14 L12 23 L10 14 L1 12 L10 10Z" fill="#FFE08A"/>`, '0 0 24 24'),
  warm: svg(`<path d="M12 2 C17 8 19 12 17 17 C16 21 8 21 7 17 C5 12 9 10 12 2Z" fill="#F08A3C"/><path d="M12 11 C14 14 14 17 12 19 C10 17 10 14 12 11Z" fill="#FFB866"/>`, '0 0 24 24'),
  cold: svg(`<g stroke="#8FA8E0" stroke-width="2.4" stroke-linecap="round"><path d="M12 2 V22 M3.3 7 L20.7 17 M3.3 17 L20.7 7"/></g><circle cx="12" cy="12" r="2.6" fill="#E4EDFB"/>`, '0 0 24 24'),
  water: svg(`<path d="M12 2 C16 9 19 12 19 15.5 C19 19.5 15.8 22 12 22 C8.2 22 5 19.5 5 15.5 C5 12 8 9 12 2Z" fill="#3C9A96"/><path d="M9 15 C9 17 10 18.5 12 19" stroke="#8FD9C9" stroke-width="2" fill="none" stroke-linecap="round"/>`, '0 0 24 24'),
  wind: svg(`<path d="M2 9 H15 C19 9 19 3 15 4 M2 15 H18 C22 15 22 21 18 20" stroke="#5CC9B5" stroke-width="2.6" fill="none" stroke-linecap="round"/>`, '0 0 24 24'),
  stone: svg(`<path d="M2 19 C2 11 7 7 12 7 C18 7 22 12 22 19Z" fill="#9E9690"/>`, '0 0 24 24'),
  live: svg(`<path d="M4 20 C4 10 10 4 21 3 C20 14 14 20 4 20Z" fill="#5FA65A"/><path d="M4 20 C9 14 13 10 17 7" stroke="#C6DE6E" stroke-width="1.6" fill="none"/>`, '0 0 24 24'),
  secret: svg(`<path d="M12 12 C6 4 1 7 3 12 C1 17 6 20 12 12Z M12 12 C18 4 23 7 21 12 C23 17 18 20 12 12Z" fill="#E0483A"/><circle cx="12" cy="12" r="2.4" fill="#9E2B2B"/>`, '0 0 24 24'),
};

const line = (d) => svg(`<g stroke="#4A2A22" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">${d}</g>`, '0 0 24 24');

/** 黄铜圆钮里的线形符号 */
export const BTN_ICONS = {
  undo: line(`<path d="M8 6 L4 10 L8 14"/><path d="M4 10 H14 C17.5 10 20 12.5 20 15.5 C20 18.5 17.5 20 14.5 20 H10"/>`),
  redo: line(`<path d="M16 6 L20 10 L16 14"/><path d="M20 10 H10 C6.5 10 4 12.5 4 15.5 C4 18.5 6.5 20 9.5 20 H14"/>`),
  erase: line(`<path d="M14 4 L20 10 L11 19 H6 L4 17 Z"/><path d="M9 9 L15 15"/><path d="M11 19 H20"/>`),
  wire: line(`<path d="M3 7 C9 18 15 18 21 7"/><circle cx="9" cy="14.5" r="1.6"/><circle cx="15" cy="14.5" r="1.6"/>`),
  speed: line(`<path d="M6 21 H18 L15 4 H9 Z"/><path d="M12 18 L16 8"/>`),
  scale5: svg(`<text x="12" y="17" text-anchor="middle" font-size="14" font-weight="700" fill="#4A2A22" font-family="system-ui,sans-serif">5</text>`, '0 0 24 24'),
  scale7: svg(`<text x="12" y="17" text-anchor="middle" font-size="14" font-weight="700" fill="#4A2A22" font-family="system-ui,sans-serif">7</text>`, '0 0 24 24'),
  songs: line(`<path d="M9 18 V5 L19 3 V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>`),
  boxes: line(`<rect x="4" y="10" width="16" height="10" rx="1"/><path d="M3 10 L12 5 L21 10"/><path d="M12 10 V20"/>`),
  weather: line(`<path d="M7 17 C3.5 17 3 12.5 6.5 12 C6.5 7.5 13 6.5 14.5 10.5 C18.5 10 20 16 16.5 17 Z"/><path d="M8 20 V20.2 M12 20.6 V20.8 M16 20 V20.2"/><path d="M17 4 V6 M21 8 H19.4 M20 5 L18.9 6.1"/>`),
  labels: line(`<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/><path d="M12 2 V5 M12 19 V22 M2 12 H5 M19 12 H22"/>`),
  journal: line(`<path d="M5 4 H17 C18 4 19 5 19 6 V20 H7 C6 20 5 19 5 18 Z"/><path d="M5 17 C5 16 6 15.5 7 15.5 H19"/><path d="M9 8 H15"/>`),
  move: line(`<path d="M12 3 V21 M3 12 H21"/><path d="M9.5 5.5 L12 3 L14.5 5.5 M9.5 18.5 L12 21 L14.5 18.5 M5.5 9.5 L3 12 L5.5 14.5 M18.5 9.5 L21 12 L18.5 14.5"/>`),
  away: line(`<path d="M5 15 V20 H19 V15"/><path d="M12 15 V4 M8 8 L12 4 L16 8"/>`),
  close: line(`<path d="M6 6 L18 18 M18 6 L6 18"/>`),
  play: line(`<path d="M8 5 L19 12 L8 19 Z"/>`),
  pause: line(`<path d="M8 5 V19 M16 5 V19"/>`),
};

/** 手势示意里的手：食指朝上 */
export const HAND_ICON = svg(`<path d="M19 5 C21.4 5 23 6.6 23 9 V20 C24 18.6 27.6 18.6 28.4 20.6 C29.6 19.2 33 19.6 33.6 21.8 C35.2 20.8 38 21.8 38 24.4 V32 C38 39 33.6 43 27 43 C21.6 43 18.6 40.6 15.6 35.8 L9.6 26.6 C8 24 11.4 21.2 13.8 23.4 L15 24.8 V9 C15 6.6 16.6 5 19 5Z" fill="#FBF3E0" stroke="#4A2A22" stroke-width="2.2" stroke-linejoin="round"/>`);

/** 天气小卡上的图：圣诞雪夜、融雪、大雪、春泉（顺序同 core 的 THEMES） */
export const THEME_ICONS = [
  svg(`<circle cx="24" cy="24" r="21" fill="#22345C"/><circle cx="31" cy="17" r="7" fill="#FFE8B0"/><path d="M3.9 30 C13 23 35 37 44.1 30 A21 21 0 0 1 3.9 30Z" fill="#E4EDFB"/><g fill="#fff"><circle cx="14" cy="14" r="1.6"/><circle cx="20" cy="22" r="1.3"/><circle cx="11" cy="23" r="1.2"/></g>`),
  svg(`<circle cx="24" cy="24" r="21" fill="#F3B483"/><path d="M3 24 A21 21 0 0 0 45 24 C34 18 14 18 3 24Z" fill="#5FA65A"/><path d="M14 34 C14 28 34 28 34 34 C34 38 14 38 14 34Z" fill="#6FC6C0"/><circle cx="24" cy="16" r="5" fill="#FFE8B0"/>`),
  svg(`<circle cx="24" cy="24" r="21" fill="#3D5286"/><path d="M4 30 C14 20 34 22 44 30 A21 21 0 0 1 4 30Z" fill="#F4F7FF"/><path d="M24 6 L26 14 L34 16 L26 18 L24 26 L22 18 L14 16 L22 14Z" fill="#FFF2C4"/>`),
  svg(`<circle cx="24" cy="24" r="21" fill="#1E4A52"/><path d="M3 22 A21 21 0 0 0 45 22 C34 27 14 17 3 22Z" fill="#4FA36A"/><path d="M15 34 C15 29 33 29 33 34 C33 38 15 38 15 34Z" fill="#8FE0D2"/><g fill="#FFE08A"><circle cx="14" cy="15" r="1.6"/><circle cx="31" cy="12" r="1.6"/><circle cx="37" cy="19" r="1.4"/></g>`),
];
