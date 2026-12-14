// 链接、复制、系统分享、内置浏览器判断。
import { encodeBox } from '../core/codec.js';

const ua = navigator.userAgent || '';
export const isWeChat = /MicroMessenger/i.test(ua);
export const isTouch = () => !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);

export const pageUrl = () => location.origin + location.pathname;
export const linkOf = (box) => `${pageUrl()}#${encodeBox(box)}`;
export function makeLinks(box) {
  return { secret: linkOf({ ...box, secret: true }), open: linkOf({ ...box, secret: false }) };
}

/** 发给对方的那句话：先说是什么、怎么打开。链接另起一行，微信里整条粘贴也能点 */
export const leadOf = (to) => `${to ? `给${to}：` : ''}做了个会响的小盒子，点开按住钥匙转一圈 🎁`;
export const messageOf = (to, url) => [leadOf(to), url].join(String.fromCharCode(10));

/** 先走剪贴板接口，不行走 execCommand，再不行返回 false（由界面把文本选中让人手动复制） */
export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch (e) { /* 微信、iframe、没权限：往下退 */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.readOnly = true;                     // iOS 不弹键盘
    ta.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;font-size:16px;-webkit-user-select:text;user-select:text';
    document.body.appendChild(ta);
    ta.focus({ preventScroll: true });
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (e) { return false; }
}

export const canShare = () => typeof navigator.share === 'function' && !isWeChat;
export async function systemShare({ title, text, url }) {
  try { await navigator.share({ title, text, url }); return true; } catch (e) { return !!(e && e.name === 'AbortError'); }
}

/** 微信里早一点拿到发声许可（老版本有效，新版本以真机为准） */
export function weixinEarlyUnlock(fn) {
  if (!isWeChat) return;
  const run = () => { try { window.WeixinJSBridge.invoke('getNetworkType', {}, fn); } catch (e) { /* 忽略 */ } };
  if (window.WeixinJSBridge) run(); else document.addEventListener('WeixinJSBridgeReady', run, { once: true });
}
