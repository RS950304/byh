// 在页面里接上 F 线：look 由 G 的壳自动挂（src/v2/ui/mount.js）；铜铃在 C1 正式接入前用 beads.adoptStage 垫上。
window.__attachF = async function (opts = {}) {
  const V = window.__v2;
  const Bd = await import('/src/v2/stage/beads.js');
  let look = V.ctx && V.ctx.look;
  let own = false;
  if (!look || !look.setNight) {          // 壳没挂上（旧壳 / 降级）：自己挂
    const L = await import('/src/v2/look.js');
    const handlers = {};
    const bus = V.bus || { on(e, f) { (handlers[e] ||= []).push(f); }, off() {}, emit(e, d) { for (const f of handlers[e] || []) f(d); } };
    look = L.init({ scene: V.scene, camera: V.camera, caseRig: V.caseRig, stage: V.stage, key: V.key, bus, now: () => V.audio.now(), music: () => V.music, LOW: V.LOW });
    const su = V.stage.update; V.stage.update = (dt, a, cam) => { su(dt, a, cam); look.update(dt); };
    own = true;
  }
  const beads = opts.beads === false || V.stage.bells ? null : Bd.adoptStage(V.stage);
  window.__F = { look, beads, Bd, own };
  return { ok: true, own, mounted: V.modules && V.modules.mounted };
};
