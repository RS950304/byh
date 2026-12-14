// 盖子夜空上的字（片名 / 盒子名），是 world.box.lid 的子物体，跟着盖子开合。
// 星闪、云、小流星由画面层自己动（world.night）。
import * as THREE from 'three';
import { BOX } from '../world/box.js';

const KAI = '"LXGW WenKai","霞鹜文楷",KaiTi,STKaiti,"Kaiti SC","楷体",serif';
const CZ = -BOX.hingeZ;                 // 盖子圆心离合页多远
export const LID_CENTER = CZ;

// 四种天气夜空各自的暗色（下标同 THEMES）
export const TONES = ['20,28,58', '70,50,96', '10,30,64', '8,36,48'];
export const FAR = 5000;
/** 贴着字形的一团软暗云：把字画到画布外，只留投影（不用 ctx.filter，iOS 不支持）。draw 里画的字要整体左移 FAR */
export function softCloud(g, tone, alpha, fs, draw) {
  g.save();
  g.shadowColor = `rgba(${tone},${alpha})`; g.shadowOffsetX = FAR; g.shadowBlur = fs * 0.3;
  g.strokeStyle = '#000'; g.lineWidth = fs * 0.34; g.lineJoin = 'round';
  draw();
  g.restore();
}

/** 写在盖子夜空上的字。一张透明贴图，按盖子当前的透视反拉，屏幕上不压扁 */
function createLidText(lid) {
  const W = 1024, H = 384, U = 13.6;     // 贴图像素、在盖子上的宽
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(U, (U * H) / W).rotateX(Math.PI / 2), mat);
  mesh.position.set(0, -0.09, CZ); mesh.renderOrder = 6; mesh.visible = false;
  lid.add(mesh);
  let cur = '', want = null, op = 0;
  function paint(t) {
    const g = cv.getContext('2d');
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#FBF3E0'; g.shadowColor = 'rgba(8,14,30,.75)'; g.shadowBlur = 12;
    g.textBaseline = 'alphabetic';
    let fs = 176;
    const font = (px) => { g.font = `${px}px ${KAI}`; };
    font(fs);
    const chars = Array.from(t.title);
    const wOf = () => chars.reduce((s, c) => s + g.measureText(c).width, 0) + fs * 0.1 * (chars.length - 1);
    if (wOf() > W * 0.82) { fs *= (W * 0.82) / wOf(); font(fs); }
    let x = W / 2 - wOf() / 2;
    const y = t.sub ? H * 0.54 : H * 0.64;
    // 字后柔暗底：一层淡的椭圆，再一层贴着字形的软云。颜色按天气取夜空自己的暗色，星点压在下面
    const tone = TONES[t.theme] || TONES[0];
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (const [at, m] of [[0, 1], [0.4, 0.82], [0.72, 0.34], [1, 0]]) gr.addColorStop(at, `rgba(${tone},${(0.5 * m).toFixed(3)})`);
    g.save(); g.shadowBlur = 0; g.translate(W / 2, t.sub ? H / 2 : y - fs * 0.36); g.scale(Math.min(W * 0.5, wOf() * 0.72 + 40), t.sub ? H * 0.5 : fs * 0.98); g.fillStyle = gr; g.fillRect(-1, -1, 2, 2); g.restore();
    g.textAlign = 'left';
    softCloud(g, tone, 0.62, fs, () => { let cx = x - FAR; for (const c of chars) { g.strokeText(c, cx, y); cx += g.measureText(c).width + fs * 0.1; } });
    for (const c of chars) { g.fillText(c, x, y); x += g.measureText(c).width + fs * 0.1; }
    if (t.sub) {
      g.textAlign = 'center';
      let s2 = 58; font(s2);
      const max = W * 0.95, w2 = g.measureText(t.sub).width;
      if (w2 > max) { s2 *= max / w2; font(s2); }
      // 副标题细，底下多垫两层影，再描粗一点
      g.lineWidth = s2 * 0.03; g.strokeStyle = '#FBF3E0'; g.lineJoin = 'round';
      g.shadowColor = 'rgba(14,22,44,.95)'; g.shadowBlur = 22;
      for (let i = 0; i < 3; i++) g.fillText(t.sub, W / 2, H * 0.83);
      g.shadowBlur = 0; g.strokeText(t.sub, W / 2, H * 0.83);
    }
    tex.needsUpdate = true;
  }
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  return {
    mesh,
    /** { title, sub } 或 null；instant 直接到位（首帧、换盒子） */
    set(t, instant = false) {
      want = t;
      if (!instant) return;
      if (t) { cur = JSON.stringify(t); paint(t); op = 1; } else op = 0;
    },
    get shown() { return op; },
    /** vis 0..1 显隐；zc 离合页多远；size 大小 */
    update(dt, camera, vis, zc, size = 1) {
      const key = want ? JSON.stringify(want) : cur;
      const target = want && key === cur ? vis : 0;
      op += (target - op) * Math.min(1, dt * 7);
      if (want && key !== cur && op < 0.04) { cur = key; paint(want); }
      mat.opacity = op;
      mesh.visible = op > 0.01;
      if (!mesh.visible) return;
      mesh.position.z = zc;
      lid.updateWorldMatrix(true, false);
      // 盖子上横向一单位和纵向一单位各是多少像素：反拉到一样
      const P = (v, x, z) => lid.localToWorld(v.set(x, 0, z)).project(camera);
      P(a, 0, zc); P(b, 1, zc); P(c, 0, zc + 1);
      const px = Math.abs(b.x - a.x) * camera.aspect, py = Math.abs(c.y - a.y);
      mesh.scale.set(size, 1, size * (py > 1e-4 ? Math.min(3, px / py) : 1));
    },
  };
}

export function createNight(world) {
  return { text: createLidText(world.box.lid) };
}
