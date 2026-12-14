// 上手（G）：首屏钥匙邀请、60 秒提示、第一次听完自动出「怎么玩」。设计依据：docs/第六轮设计.html §6。
//   - 钥匙邀请：拧之前钥匙轻轻呼吸（暖光晕 + 微微放大），第一次来的人旁边有一句「拧一下钥匙，听它唱一首」；工具栏先半透明。
//     第一次上弦就收起；工具栏被碰到也立刻恢复。
//   - 60 秒提示：60 秒里一条新反应都没碰到（松手 / 撤销新出现的反应、礼物拆开都算碰到），就让「差一点」的那盏灯呼吸两下。
//     优先 N1（灯离雪边差一点）；没有就取第一条带锚点的差一点。每次提示后重新计时，一次打开最多 3 次。不点亮工具图标。
//   - 「怎么玩」：[fb·p2a] 不再自动出（原来第一次听完一首后自动弹）；第一次来并进欢迎卡，之后在右上角「?」里。
import * as THREE from 'three';
import { BUS } from '../contract.js';

const STORE_ONBOARD = 'musicbox.v2.onboard';   // 约定变更提案（docs/m2-contract-changes/G.md）：并入 STORE
const HINT_AFTER = 60, HINT_MAX = 3;

function readStore() { try { return JSON.parse(localStorage.getItem(STORE_ONBOARD) || '{}') || {}; } catch (e) { return {}; } }
function writeStore(o) { try { localStorage.setItem(STORE_ONBOARD, JSON.stringify(o)); } catch (e) { /* 隐私模式：不记 */ } }

export function initOnboard(ctx, shell) {
  const { bus } = ctx, flags = shell.flags;
  const st = readStore();
  const ui = document.getElementById('ui');
  let inviting = flags.invite, t = 0;

  // —— 钥匙邀请 ——
  const key = shell.key;
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: shell.glowTex, color: '#ffcf86', transparent: true, opacity: 0, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
  halo.renderOrder = 20; halo.visible = false; halo.name = 'key-invite';
  key.parent.add(halo);
  key.updateWorldMatrix(true, true);
  const keyBox = new THREE.Box3().setFromObject(key), keyC = keyBox.getCenter(new THREE.Vector3()), keyS = keyBox.getSize(new THREE.Vector3());
  key.parent.worldToLocal(keyC);
  halo.position.copy(keyC);
  const haloS = Math.max(keyS.x, keyS.y, keyS.z) * 0.95;
  const label = document.createElement('div');
  label.id = 'invite';
  const receiving = !!(shell.receive && shell.receive());
  label.innerHTML = receiving ? '拧一下钥匙<br><span>打开声音，听它唱一首</span>' : '拧一下钥匙<br><span>听它唱一首</span>';   // [gift·R5 E4] 收礼的人：拧之前提一句开声音（静音键 / 微信里第一次常常没声）
  document.body.appendChild(label);
  const showLabel = inviting && (!st.wound || receiving);   // 收礼的人每次都说（这是别人的盒子，第一次来）
  if (inviting) { document.body.classList.add('inviting'); halo.visible = true; }
  const keyScale0 = key.scale.clone();
  function endInvite() {
    if (!inviting) return;
    inviting = false;
    document.body.classList.remove('inviting');
    label.classList.remove('on');
    halo.visible = false;
    key.scale.copy(keyScale0);
    if (!st.wound) { st.wound = 1; writeStore(st); }
  }
  bus.on(BUS.SONG_START, endInvite);
  bus.on(BUS.MUSIC, (e) => { if (e.type === 'wind') endInvite(); });
  ui.addEventListener('pointerdown', () => document.body.classList.remove('inviting'), { capture: true });

  function placeInvite() {
    const p = shell.keyScreen(), w = label.offsetWidth || 110, h = label.offsetHeight || 48;
    const d = shell.domeRect ? shell.domeRect() : null, M = 8, G = 10;
    const uiR = ui && getComputedStyle(ui).display !== 'none' ? ui.getBoundingClientRect() : null;
    const dockTop = uiR && uiR.height > 1 ? Math.min(innerHeight, uiR.top) : innerHeight;
    // 碰没碰玻璃：球的屏幕圆（d.cx, d.cy, d.r）里、且在前沿罩脚（d.yCut）以上的部分才是玻璃；底座正面不算
    const hitDome = (c) => {
      if (!d) return false;
      if (d.r == null) return c.x < d.x1 && c.x + w > d.x0 && c.y < d.y1 && c.y + h > d.y0;
      if (c.y >= d.yCut) return false;
      const nx = Math.max(c.x, Math.min(d.cx, c.x + w)), ny = Math.max(c.y, Math.min(d.cy, Math.min(c.y + h, d.yCut)));
      return Math.hypot(nx - d.cx, ny - d.cy) < d.r + 6;
    };
    // 收礼：读完的信笺（receive.js #letter）停在信封原来的地方——手机上正好在钥匙下方；小签不能压在它上面（12-10 加载截图里压了半张）
    const L = document.getElementById('letter');
    const lr = L && L.classList.contains('on') && !L.classList.contains('dim') && !L.classList.contains('big') ? L.getBoundingClientRect() : null;
    const hitLetter = (c) => !!lr && c.x < lr.right + 4 && c.x + w > lr.left - 4 && c.y < lr.bottom + 4 && c.y + h > lr.top - 4;
    const inside = (c) => c.x >= M && c.x + w <= innerWidth - M && c.y >= M && c.y + h <= dockTop - M && !hitLetter(c);
    const clampX = (x) => Math.max(M, Math.min(innerWidth - w - M, x));
    const cands = [
      { x: clampX(p.x - w / 2), y: p.y + 20 },                // 钥匙正下方的桌面（靠屏幕边时往里收）
      { x: p.x + 28, y: p.y - h / 2 },                        // 钥匙右边
      { x: p.x - 28 - w, y: p.y - h / 2 },                    // 钥匙左边（底座正面，不压玻璃）
    ];
    if (d) {
      cands.push({ x: Math.min(p.x, d.x1) - w / 2, y: d.y1 + G });                      // 罩子正下方（底座前面的桌上）
      cands.push({ x: Math.max(M, Math.min(innerWidth - w - M, p.x - w / 2)), y: d.y0 - h - G });   // 罩顶上方（钥匙那一侧）
    }
    for (const c of cands) if (inside(c) && !hitDome(c)) return c;
    const c = cands[cands.length - 1];
    return { x: Math.max(M, Math.min(innerWidth - w - M, c.x)), y: Math.max(M, Math.min(dockTop - h - M, c.y)) };
  }

  // —— 60 秒提示 ——
  let quiet = 0, hints = 0, editing = false;
  bus.on(BUS.RESULT, ({ diff, cause }) => { if ((cause === 'edit' || cause === 'undo') && diff && diff.reactions.added.length) quiet = 0; });
  bus.on(BUS.GIFT_OPEN, () => { quiet = 0; });
  bus.on(BUS.EDIT_BEGIN, () => { editing = true; });
  bus.on(BUS.EDIT_END, () => { editing = false; });
  function pickNear() {
    const r = ctx.getResult();
    if (!r || !r.near || !r.near.length) return null;
    const live = (n) => n.anchor != null && ctx.props.byId(n.anchor);
    return r.near.find((n) => n.rid === 'N1' && live(n)) || r.near.find(live) || null;
  }

  // [fb·p2a] 「怎么玩」不再在听完第一首后自动弹（12-05 用户）：第一次来时并进欢迎卡（ui/welcome.js），之后在右上角「?」里。

  return {
    update(dt) {
      t += dt;
      if (inviting) {
        const b = 0.5 + 0.5 * Math.sin(t * (Math.PI * 2 / 2.6));   // 2.6 秒一次呼吸
        halo.material.opacity = 0.1 + 0.22 * b;
        halo.scale.setScalar(haloS * (0.9 + 0.18 * b));
        key.scale.copy(keyScale0).multiplyScalar(1 + 0.035 * b);
        if (showLabel) {
          // [edit·b1] 带底板的小签，永远在罩子的屏幕范围以外（原来定在钥匙右上方 (30, −150)，竖屏时正好压在罩沿和铃排上）：
          //   依次试「钥匙正下方的桌面」「钥匙右边」「钥匙左下」「罩子正下方」「罩顶上方」，取第一个不碰罩子、不碰底部界面、整块在屏幕里的
          const pos = placeInvite();
          label.style.transform = `translate(${Math.round(pos.x)}px, ${Math.round(pos.y)}px)`;
          if (t > 1.2) label.classList.add('on');
        }
      }
      if (flags.hint60 && hints < HINT_MAX && !editing && !receiving) {   // 收礼流程里不出游戏钩子
        quiet += dt;
        if (quiet > HINT_AFTER) {
          const n = pickNear();
          quiet = 0;
          if (n) { hints++; shell.breathe(n.anchor); bus.emit('hint:near', { near: n }); }
        }
      }
    },
    endInvite,
    get inviting() { return inviting; },
    get labelRect() { const r = label.getBoundingClientRect(); return { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom, on: label.classList.contains('on') }; },   // [edit·b1] 自测
    get quiet() { return quiet; },
    set quiet(v) { quiet = v; },
    get hints() { return hints; },
  };
}
