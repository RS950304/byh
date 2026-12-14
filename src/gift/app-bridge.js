// 礼物流程与应用之间唯一的接缝：只用 docs/app-api.md 的 app 对象；拍封面时另用 window.__mb.setTime / resume 定格。
// 礼物流程其他文件不直接碰 app 与 __mb。
import { evaluate } from '../core/reactions.js';
import { schedule, lapSeconds } from '../core/sequencer.js';

const TAU = Math.PI * 2;

export function createBridge(app) {
  const { world, audio } = app;
  const frames = [];
  let suspended = false;              // 拍封面时不跑礼物流程的逐帧逻辑
  app.onFrame((dt, T) => { if (!suspended) for (const f of frames) f(Math.min(0.1, Math.max(0, dt)), T); });

  return {
    world, audio,
    onFrame(f) { frames.push(f); },
    onWarm: (cb) => app.onWarm(cb),
    getBox: () => app.getBox(),
    loadBox: (b, o) => app.loadBox(b, o) || { ok: true },
    patchBox: (p) => app.patchBox(p),
    /** 只换画面与声音，不进撤销栈、不记图鉴 */
    show: (b, o) => app.show(b, o),
    undo: () => app.undo(),
    onReplace: (cb) => app.onReplace(cb),
    /** 信出来时曲子让一让：降 3 分贝 */
    duck(on) { audio.setMasterVolume(on ? 0.8 * 0.708 : 0.8); },
    play(instant) { app.player.play({ instant }); },
    stop(instant) { app.player.stop({ instant }); },
    seek(beat) { app.player.seek(beat); },
    beat: () => app.player.beat(),
    beatSec: () => app.player.beatSec,
    /** 手势里调用。触屏上 pointerdown 不算用户激活，松手时必须再来一次 */
    unlock() { try { app.unlock(); if (!audio.unlocked) audio.unlock(); } catch (e) { console.warn('[gift] unlock', e); } },
    fx(name, o) { if (audio.unlocked) audio.fx(name, o); },   // 没解锁时不排，否则恢复那一刻会一起响
    setEditing(on) { app.setMode(on ? 'make' : 'gift'); },
    get editing() { return app.mode === 'make'; },
    uiRoot: () => app.ui && app.ui.root,
    onBoxChange: (cb) => app.onBoxChange(cb),
    act: (name, o) => { try { app.act(name, o); } catch (e) { /* 主角可缺 */ } },
    knows: (id) => !!(app.journal && app.journal.has(id)),
    derive: (box) => evaluate(box),
    lapSeconds: (box) => lapSeconds(box.speed),
    /**
     * 拍一张 w×h：转盘停在「同一拍上东西最多」的那一拍刚响过 0.09 秒（弹起最高点）。返回 2D canvas。
     * aim(camera, aspect) 改机位。拍完恢复到原来的拍位置与播放状态。
     */
    snapshot(w, h, box, aim) {
      const plan = schedule(box, evaluate(box));
      const count = new Array(32).fill(0);
      for (const it of box.items) count[it.step] += 10;
      for (const e of plan.events) if (e.source === 'lamp') count[e.beat] += 1;
      let best = 0;
      for (let i = 1; i < 32; i++) if (count[i] > count[best]) best = i;
      const t = (best + 32) * plan.beatSeconds + 0.09;        // 第二圈：经线延迟过来的也都在
      const out = document.createElement('canvas');
      out.width = w; out.height = h;
      const keepBeat = app.player.beat(), keepPlay = app.player.playing;
      suspended = true;
      try {
        world.setTimeOfIntro(1);
        window.__mb.setTime(t);
        world.withSize(w, h, { shot: 'wide' }, () => {
          if (aim) aim(world.camera, w / h);
          world.setSpin((-TAU * (t / plan.beatSeconds)) / 32);
          world.update(0, t);
          world.render();
          out.getContext('2d').drawImage(world.renderer.domElement, 0, 0, w, h);   // 画布内容在本任务内有效
        });
      } finally {
        suspended = false;
        window.__mb.resume();
        app.player.seek(keepBeat);
        if (keepPlay) app.player.play({ instant: true }); else app.player.stop({ instant: true });
      }
      return out;
    },
  };
}
