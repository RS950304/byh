// [fb·p1] 送出去的样子：复制文案、页面标题、系统分享（思路沿用 v1 src/gift/share.js）。
//   文案：「🎁 阿森给你封了一只八音盒，拆开听听：」换行，链接单独一行、后面什么都不跟（聊天里整段粘贴，链接也能点）。
//   标题：「给小雨的八音盒」（微信内转发卡片、浏览器标签页用它）；没写称呼 = 「一只八音盒」。
//   分享：触屏设备、不在微信里、有 navigator.share 时走系统分享；否则（含电脑）写剪贴板，再不行退回 execCommand。
const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
export const isWeChat = /MicroMessenger/i.test(ua);
const NL = String.fromCharCode(10);

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
/** 第一行：谁封的 */
export function giftLead(letter) {
  const from = clean(letter && letter.from);
  return `🎁 ${from || '有人'}给你封了一只八音盒，拆开听听：`;
}
/** 整段：第一行 + 链接（链接单独一行，是最后一行） */
export const giftText = (letter, url) => giftLead(letter) + NL + url;
/** 页面标题 */
export function giftTitle(letter) {
  const to = clean(letter && letter.to);
  return to ? `给${to}的八音盒` : '一只八音盒';
}

export const canShare = () => typeof navigator !== 'undefined' && typeof navigator.share === 'function' && !isWeChat
  && typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

export async function copyText(text) {
  try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; } } catch (e) { /* 往下退 */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.readOnly = true;
    ta.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;font-size:16px;-webkit-user-select:text;user-select:text';
    document.body.appendChild(ta);
    ta.focus({ preventScroll: true }); ta.select(); ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (e) { return false; }
}

/**
 * 送出：返回 'shared' | 'cancelled' | 'copied' | 'failed'。
 * 系统分享只给 text（链接已在最后一行）：不另传 url，免得有的应用把链接再拼一遍。
 */
export async function sendGift(letter, url) {
  const text = giftText(letter, url);
  if (canShare()) {
    try { await navigator.share({ title: giftTitle(letter), text }); return 'shared'; }
    catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
  }
  return (await copyText(text)) ? 'copied' : 'failed';
}
