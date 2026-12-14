// 画面层统一入口。接口说明见 docs/world-api.md。
import * as THREE from 'three';
import { PAL, R, LIGHT, SHARED, MAX_PULSE, MAX_POINT_LIGHTS, clockDir, clockAngle, smooth } from './shared.js';
import { createBox, BOX } from './box.js';
import { createGround, STAGE_TOP_Y } from './ground.js';
import { createSky, createLidMotion } from './sky.js';
import { THEME_LOOKS, copyLook, lerpLook } from './themes.js';
import { THEMES } from '../core/state.js';
import { createPost } from './post.js';
import { createShadowField } from './fx/shadowField.js';
import { createWonders } from './fx/wonders.js';
import { cellToLocal } from '../core/grid.js';

const FOV = 28;
const d2r = THREE.MathUtils.degToRad;

/** 固定机位表。pitch 俯角（度），yaw 绕竖轴（度，0 = 从 6 点方向看），dist 相机到目标的距离 */
const [lx, lz] = clockDir(LIGHT.clock);
export const SHOTS = {
  // 默认全景。fit 表示按画幅自动定距离和上下位置（见 poseOf）
  wide: { target: [0, 0.4, 0], pitch: 31, yaw: 0, fit: 'wide' },
  // 编辑机位：俯角高，对着转盘靠镜头的半边；缩放与前后平移由 setEditView 给
  edit: { target: [0, 0, 3.2], pitch: 60, yaw: 0, fit: 'edit' },
  // 贴近灯下的草地
  close: { target: [lx * 4.3, 0.35, lz * 4.3 + 0.2], pitch: 24, yaw: -16, dist: 9.5 },
  // 盘缘与木盒交界（正前偏右）
  rim: { target: [2.6, -0.1, 7.0], pitch: 26, yaw: 14, dist: 8.5 },
  // 正俯视（编辑）
  top: { target: [0, 0, 0.0], pitch: 89.9, yaw: 0, dist: 44 },
  // 整盒带盖子完整入画
  gift: { target: [0, 3.6, -1.0], pitch: 30, yaw: 0, dist: 62 },
  // 合盖状态（收礼页第一屏），俯角 48
  closed: { target: [0, -0.6, 0], pitch: 48, yaw: 0, dist: 50 },
};

export function createWorld({ canvas, quality = 'high', blades } = {}) {
  const low = quality === 'low';
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: low, alpha: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;        // 色值直出，不做色调映射
  renderer.setClearColor(PAL.bg[2], 1);
  renderer.info.autoReset = false;
  let maxPR = low ? 1.5 : 2;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 1, 200);

  // —— 组装 ——
  const sky = createSky({ quality });
  const box = createBox({ quality });
  const ground = createGround({ quality, blades });
  const shadowField = createShadowField({ quality });
  const night = createLidMotion(box.lidFx);
  const lanternWorldAngle = clockAngle(LIGHT.clock);

  const turntable = new THREE.Group(); turntable.name = 'turntable';
  turntable.add(box.turntableBase, ground.group);
  const stage = new THREE.Group(); stage.name = 'stage';
  stage.position.y = STAGE_TOP_Y;                    // 树桩顶面；不随转盘转
  scene.add(sky.group, box.root, turntable, stage);

  // 编辑模式的落点细圈：贴地一圈加一条连到黄铜圈拍线的细线，画在草之上
  const cursorMat = new THREE.MeshBasicMaterial({ color: PAL.lampCore, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false });
  const cursor = new THREE.Group(); cursor.visible = false; cursor.renderOrder = 20;
  const cursorRing = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.295, 40).rotateX(-Math.PI / 2), cursorMat);
  const cursorLine = new THREE.Mesh(new THREE.PlaneGeometry(0.035, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5), cursorMat);
  cursorRing.renderOrder = cursorLine.renderOrder = 20;
  cursor.add(cursorRing, cursorLine);
  cursor.position.y = 0.06;
  turntable.add(cursor);
  let editOn = false, hiCell = null;
  // 格位圆点：很淡的一层提示，画在草之上（草在圆点处同时被压低）。只在编辑模式下绘制
  const dotGeo = new THREE.BufferGeometry();
  {
    const cell = [];
    for (let ring = 0; ring < 8; ring++) for (let st = 0; st < 32; st++) cell.push(ring, st, 0);
    for (let ring = 0; ring < 8; ring++) cell.push(ring, 0, 1);          // 触发线上的 8 个点
    dotGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(cell.length), 3));
    dotGeo.setAttribute('aCell', new THREE.Float32BufferAttribute(cell, 3));
  }
  const dotMat = new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false,
    uniforms: { uEdit: SHARED.uEdit, uPx: { value: 30 }, uCol: { value: PAL.snow[0] } },
    vertexShader: /* glsl */ `
      attribute vec3 aCell;
      uniform vec4 uEdit; uniform float uPx;
      varying float vW;
      void main() {
        float rr = 6.7 - 0.6 * aCell.x;
        float sa, w;
        if (aCell.z > 0.5) { sa = uEdit.y; w = uEdit.z < -0.5 ? 0.25 : 0.0; }
        else {
          sa = aCell.y * 0.19634954;
          float dr = abs(aCell.x - uEdit.z);
          w = uEdit.z < -0.5 ? 0.0 : (dr < 0.5 ? 0.4 : (dr < 1.5 ? 0.15 : 0.0));
        }
        vW = w * uEdit.x;
        vec4 mv = modelViewMatrix * vec4(rr * sin(sa), 0.1, rr * cos(sa), 1.0);
        gl_PointSize = max(0.13 * uPx / -mv.z, 3.0);
        gl_Position = vW > 0.001 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uCol; varying float vW;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(uCol, vW * (1.0 - smoothstep(0.7, 1.0, d)));
        #include <colorspace_fragment>
      }`,
  });
  const dots = new THREE.Points(dotGeo, dotMat);
  dots.frustumCulled = false; dots.renderOrder = 19; dots.visible = false;
  turntable.add(dots);

  const post = low ? null : createPost({ renderer, scene, camera });

  // —— 状态 ——
  let time = 0, spin = 0, pulseI = 0, shotName = 'wide', frameMs = 0;
  let viewW = 1, viewH = 1, degraded = false;
  const lampPos = new THREE.Vector3();
  const stats = { calls: 0, triangles: 0 };

  function applySpin() {
    turntable.rotation.y = spin + lanternWorldAngle;
    SHARED.uSpin.value = turntable.rotation.y;
    box.setKeyTurn(spin * 4);                        // 钥匙以转盘 4 倍角速度回转
    SHARED.uEdit.value.y = -spin;                    // 触发线在转盘本地的角度
  }

  // —— 天气 ——
  const look = copyLook(THEME_LOOKS[0]), lookFrom = copyLook(THEME_LOOKS[0]);
  const THEME_SEC = 0.8;
  let theme = 0, themeFrom = 0, themeT0 = null;       // themeT0 非空 = 正在过渡
  function applyLook() {
    SHARED.uLampCol.value.copy(look.lampCol);
    SHARED.uMoonCol.value.copy(look.moonCol);
    SHARED.uNight.value.copy(look.night);
    SHARED.uAmbTint.value.copy(look.ambTint);
    SHARED.uLitTint.value.copy(look.litTint);
    SHARED.uAmbLift.value = look.ambLift;
    ground.setLook(look);
    sky.setLook(look);
    box.setLampLook(look.lampCol, look.lampLevel);
    const fx = box.lidFx;
    fx.cloud.value = look.cloud * night.level.cloud;
    fx.cloudCol.value.copy(look.cloudCol);
    fx.warm.value = look.lidWarm;
    fx.starK.value = look.starK * night.level.stars;
  }
  function finishTheme() {
    themeT0 = null;
    lerpLook(look, lookFrom, THEME_LOOKS[theme], 1);
    ground.setField(theme, theme);
    box.setLidSky(theme, theme);
    box.lidFx.weight.value.set(0, 0, 0, 0).setComponent(theme, 1);
    applyLook();
  }
  function stepTheme(t) {
    if (themeT0 === null) return;
    const k = (t - themeT0) / THEME_SEC;
    if (k >= 1 || k < 0) { finishTheme(); return; }       // 拨时间往回走也直接到位
    const e = k * k * (3 - 2 * k);
    lerpLook(look, lookFrom, THEME_LOOKS[theme], e);
    ground.setFieldMix(e);
    box.lidFx.mix.value = e;
    box.lidFx.weight.value.set(0, 0, 0, 0).setComponent(themeFrom, 1 - e).setComponent(theme, e);
    applyLook();
  }

  // —— 机位 ——
  // bottomInset：画面下方被界面占掉的高度（CSS 像素），全景把盒子压在它上面，编辑机位把内容居中在剩下的部分
  let bottomInset = 0;
  const edit = { k: 0, zoom: 1, z: null };         // k 全景 → 编辑机位的混合量；zoom 编辑缩放；z 编辑机位看向的前后位置（null 用默认）
  const TAN_H = Math.tan(d2r(FOV / 2));

  /** 机位 name 在当前画幅下的参数 */
  function poseOf(name) {
    const s = SHOTS[name] || SHOTS.wide;
    const aspect = viewW / viewH;
    const p = { x: s.target[0], y: s.target[1], z: s.target[2], pitch: s.pitch, yaw: s.yaw, dist: s.dist, offX: 0, offY: 0 };
    if (s.fit === 'wide') {
      let pad;
      if (aspect >= 1) {
        // 横屏：转盘直径占画面宽度约 46%，重心在转盘；盖子上缘出画
        p.dist = (2 * R) / (0.46 * 2 * TAN_H * Math.max(aspect, 1.5));
        p.offX = 0.03; pad = 0.012;
      } else {
        // 竖屏：转盘占屏宽近九成、俯角大（更圆），盒子压在底部界面上方，盖子露出下面大半、上缘留给夜空
        const w = Math.min(0.92, 0.66 / aspect);
        p.dist = (2 * R) / (w * 2 * TAN_H * aspect);
        p.pitch = 57; pad = 0.014;
      }
      // 盒底正前方那一点落在底部界面上沿再往上 pad
      p.offY = screenY(p, 0, -2.95, 8.2) - (1 - bottomInset / viewH - pad);
    } else if (s.fit === 'edit') {
      const portrait = aspect < 1;
      const w = (portrait ? 2.15 : 0.62) * edit.zoom;
      p.dist = (2 * R) / (w * 2 * TAN_H * aspect);
      p.pitch = portrait ? 60 : 50;
      p.z = edit.z ?? (portrait ? 3.2 : 1.7);
      p.offY = bottomInset / viewH / 2;
    } else if (aspect < 1.2) {
      p.dist = s.dist * Math.min(2.4, 1.2 / aspect) * (s.pitch > 80 ? 1.0 : 0.8);
    }
    return p;
  }
  /** 参数 p 下（不计偏移）世界点的屏幕纵向位置，0 在上、1 在下 */
  function screenY(p, x, y, z) {
    const cp = Math.cos(d2r(p.pitch)), sp = Math.sin(d2r(p.pitch));
    const dy = y - p.y, dz = z - p.z;                 // 只用于 yaw = 0 的机位
    const depth = p.dist - (dy * sp + dz * cp);
    const up = dy * cp - dz * sp;
    return 0.5 - up / depth / TAN_H / 2;
  }
  function applyShot() {
    let p = poseOf(shotName);
    if (edit.k > 0 && shotName === 'wide') {
      const b = poseOf('edit'), k = edit.k;
      const L = (u, v) => u + (v - u) * k;
      p = { x: L(p.x, b.x), y: L(p.y, b.y), z: L(p.z, b.z), pitch: L(p.pitch, b.pitch), yaw: L(p.yaw, b.yaw), dist: Math.exp(L(Math.log(p.dist), Math.log(b.dist))), offX: L(p.offX, b.offX), offY: L(p.offY, b.offY) };
    }
    const aspect = viewW / viewH;
    const pt = d2r(p.pitch), y = d2r(p.yaw);
    camera.position.set(p.x + Math.sin(y) * Math.cos(pt) * p.dist, p.y + Math.sin(pt) * p.dist, p.z + Math.cos(y) * Math.cos(pt) * p.dist);
    camera.up.set(0, 1, 0);
    camera.lookAt(p.x, p.y, p.z);
    camera.aspect = aspect;
    if (p.offX || p.offY) camera.setViewOffset(viewW, viewH, p.offX * viewW, p.offY * viewH, viewW, viewH);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const dbH = renderer.getDrawingBufferSize(dbSize).y;
    sky.setProjection(dbH / (2 * TAN_H), aspect);
    box.lidFx.px.value = dbH / (2 * TAN_H) / 2;
    dotMat.uniforms.uPx.value = dbH / TAN_H / 2;
  }
  const dbSize = new THREE.Vector2();
  function applySize(w, h, pr) {
    viewW = w; viewH = h;
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    if (post) post.setSize(w, h, pr);
    applyShot();
  }

  const world = {
    scene, camera, renderer, turntable, stage, quality,
    box, ground, sky, post, shadowField,
    lanternWorldAngle,
    shots: SHOTS,
    /** 盖子夜空的微动：soon(t, 秒) 让一颗小流星快来、last 最近一颗的起飞时刻、set({stars, cloud, meteors}) 调浓淡 */
    night,
    /** 当前天气的下标 */
    get theme() { return theme; },
    /**
     * 换天气（core/state.js 的 THEMES 下标 0..3，或英文 id）。animate 为真时 0.8 秒过渡，否则当帧到位。
     * 雪地判定（snowAt）立刻按新的雪场；贴地东西的抬高要应用层重算（见 docs/world-api.md）。
     * 返回 { index, id, name, changed, mood: { expression, pose } }：主角的默认情绪，供应用层用
     */
    setTheme(id, { animate = true } = {}) {
      let i = typeof id === 'string' ? THEMES.findIndex((x) => x.id === id) : id;
      if (!Number.isInteger(i) || !THEME_LOOKS[i]) i = 0;
      const changed = i !== theme;
      if (changed) {
        if (themeT0 !== null) finishTheme();               // 上一次还没过渡完：先到位再换
        themeFrom = theme; theme = i;
        lerpLook(lookFrom, look, look, 0);
        if (animate) {
          ground.setField(themeFrom, theme);
          box.setLidSky(themeFrom, theme);
          themeT0 = time;
        } else finishTheme();
      } else if (!animate && themeT0 !== null) finishTheme();
      return { index: i, id: THEMES[i].id, name: THEMES[i].name, changed, mood: { ...THEME_LOOKS[i].mood } };
    },
    /** 空闲时把四种天气的雪场和夜空烘好，之后换天气每次只剩几毫秒 */
    prebakeThemes() { for (let i = 0; i < THEME_LOOKS.length; i++) { ground.prebake(i); box.prebakeLidSky(i); } },

    /** 转盘转角。直接传 core 的 rotation.y(t) = −2π·t/lap；spin=0 时本地 step 0 正在灯下 */
    setSpin(rad) { spin = rad; applySpin(); },
    /** 收礼入场：0 合盖全暗（只剩余烬），1 开盖灯亮 */
    setTimeOfIntro(k) {
      box.setIntro(k);
      const st = box.introState();
      ground.setWake(st.wake);
      sky.setDim(0.8 + 0.2 * st.wake);
      turntable.visible = stage.visible = box.contentVisible();
    },
    /** 某处响了：草被震开一圈并亮一下。x、z 为转盘本地坐标。可同时存在 16 个 */
    pulseAt(x, z, strength = 1) {
      SHARED.uPulse.value[pulseI].set(x, z, time, strength);
      pulseI = (pulseI + 1) % MAX_PULSE;
    },
    /** 提灯被拍子带一下（每拍触发时调用） */
    kickLantern(amp = 1) { box.kick(amp); },
    /** 脚下软影与草窝：[{x, z, r, h}]，转盘本地坐标，最多 64 个。东西增删或换形时调用 */
    setShadowCasters(list) { shadowField.setCasters(list); },
    /**
     * 摆在地上的小光源（小灯等），照暖周围的草、雪和用 createToonMaterial 的道具。
     * list：[{x, z, radius, intensity, color}]，转盘本地坐标，最多 16 个；radius 默认 1.2，intensity 0..1 默认 0.8，
     * color 可为 THREE.Color、十六进制数或字符串，默认提灯光色。整表重传；传空数组关闭
     */
    setPointLights(list = []) {
      const n = Math.min(MAX_POINT_LIGHTS, list.length);
      for (let i = 0; i < n; i++) {
        const L = list[i];
        SHARED.uPL.value[i].set(L.x, L.z, L.radius ?? 1.2, L.intensity ?? 0.8);
        const c = L.color === undefined || L.color === null ? PAL.lamp : L.color;
        if (c.isColor) SHARED.uPLCol.value[i].copy(c); else SHARED.uPLCol.value[i].set(c);
      }
      SHARED.uPLCount.value = n;
    },
    groundHeightAt(x, z) { return ground.heightAt(x, z); },
    /** 编辑模式：开着时在触发线上显示 8 个很淡的圆点（每圈一个），提示「灯照的是这条线」 */
    setEditMode(on) {
      editOn = !!on;
      SHARED.uEdit.value.x = editOn ? 1 : 0;
      dots.visible = editOn;
      if (!editOn) world.highlightCell(null);
    },
    /** 手里拿着东西时高亮一个格位：所在圈显示 32 个圆点、相邻两圈更淡，格位处一个落点细圈并连到拍线。传 null 取消 */
    highlightCell(ring, step) {
      if (ring === null || ring === undefined || step === null || step === undefined) {
        hiCell = null; cursor.visible = false;
        SHARED.uEdit.value.z = -1; SHARED.uHiCell.value.z = 0;
        return;
      }
      hiCell = { ring, step };
      const { x, z } = cellToLocal(ring, step);
      const r = Math.hypot(x, z);
      cursor.visible = true;
      cursor.position.set(x, 0.06, z);
      cursor.rotation.y = Math.atan2(x, z);            // 本地 +z 指向盘外
      cursorLine.position.z = 0.3; cursorLine.scale.z = Math.max(0.01, R + 0.2 - r - 0.3);
      SHARED.uEdit.value.z = ring; SHARED.uEdit.value.w = step;
      SHARED.uHiCell.value.set(x, z, 1);
    },

    update(dt, t) {
      time = t !== undefined ? t : time + dt;
      SHARED.uTime.value = time;
      stepTheme(time);
      sky.update(time);
      world.wonders?.update(dt, time);                // 奇观：须在 box.update 之前（首次发现时的压暗当帧生效）
      box.update(time);
      box.root.updateMatrixWorld(true);
      box.getLampPos(lampPos);
      const st = box.introState();
      SHARED.uLampPos.value.copy(lampPos);
      // 光斑中心跟着灯芯晃；长轴沿触发线（盘心指向 8 点）
      SHARED.uSpot.value.set(lampPos.x, lampPos.z, lx, lz);
      // 杆放倒时灯在盒外，光斑不该落在盘面上
      SHARED.uLampLevel.value = st.lamp * st.flicker * (1 - st.fold * 0.85) * look.lampLevel;
      const fx = box.lidFx;
      night.update(time, fx.aur.value[0].x + fx.aur.value[1].x > 0.05 || fx.star.value > 0.02, SHARED.uLampLevel.value);
      fx.cloud.value = look.cloud * night.level.cloud;
      fx.starK.value = look.starK * night.level.stars;
    },
    render() {
      const t0 = performance.now();
      renderer.info.reset();
      box.setLidRound(camera);                                           // 月亮、大星补成正圆
      ground.stepThin(time);
      ground.setFarView(smooth(21, 34, camera.position.length()));      // 全景：草叶变宽变少、收掉碎高光
      const c = Math.cos(turntable.rotation.y), s = Math.sin(turntable.rotation.y);
      shadowField.render(renderer, lampPos.x * c - lampPos.z * s, lampPos.x * s + lampPos.z * c);
      if (post) post.render(); else renderer.render(scene, camera);
      stats.calls = renderer.info.render.calls;
      stats.triangles = renderer.info.render.triangles;
      frameMs = performance.now() - t0;
    },
    resize(w, h) { applySize(w, h, Math.min(window.devicePixelRatio || 1, maxPR)); },
    /** 跑不动时降一次：像素比低档 1、高档 1.25，草收掉四成（叶片一片片收，不闪）。再调无效 */
    degrade() {
      const to = low ? 1 : 1.25;
      if (degraded) return false;
      degraded = true;
      maxPR = Math.min(maxPR, to);
      ground.thin(0.6);
      world.resize(viewW, viewH);
      return true;
    },
    get degraded() { return degraded; },
    /** 第一帧之前把着色器一起交给显卡编（一个一个等要多花一倍时间），编的时候主线程空着，加载屏照样呼吸。最多等 limit 毫秒 */
    warm(limit = 4000) {
      const keep = renderer.getRenderTarget();
      if (post) renderer.setRenderTarget(post.composer.renderTarget1);      // 高档画进线性的中间画布，着色器不是同一套
      let p;
      try { p = renderer.compileAsync(scene, camera); } catch (e) { p = Promise.resolve(); }
      renderer.setRenderTarget(keep);
      return Promise.race([p, new Promise((r) => setTimeout(r, limit))]).catch(() => {});
    },
    /** WebGL 上下文接回来之后：底色与统计方式要重设，其余 three 自己重传 */
    restore() {
      renderer.setClearColor(PAL.bg[2], 1);
      renderer.info.autoReset = false;
    },
    /** 画面下方被界面占掉的高度（CSS 像素）。全景的盒子压在它上面 */
    setBottomInset(px) { if (px !== bottomInset) { bottomInset = px; applyShot(); } },
    /**
     * 编辑机位（只在机位 wide 上混合）。k：0 全景 → 1 编辑机位（缓动由调用方做）；zoom：缩放倍数，1 为默认；z：镜头看向的前后位置（世界 z，null 用默认）
     */
    setEditView(v) {
      if (v.k !== undefined) edit.k = v.k;
      if (v.zoom !== undefined) edit.zoom = v.zoom;
      if (v.z !== undefined) edit.z = v.z;
      applyShot();
    },
    getEditView: () => ({ ...edit, zDefault: viewW < viewH ? 3.2 : 1.7 }),
    /** 临时把画布缓冲改成 w×h（像素比 1）、机位改成 shot，执行 fn（里面自己 update / render / 取图），再原样改回 */
    withSize(w, h, { shot = 'wide', bottomInset: bi = 0 } = {}, fn) {
      const keep = { w: viewW, h: viewH, pr: renderer.getPixelRatio(), shot: shotName, bi: bottomInset, k: edit.k };
      shotName = shot; bottomInset = bi; edit.k = 0;
      applySize(w, h, 1);
      try { return fn(); } finally {
        shotName = keep.shot; bottomInset = keep.bi; edit.k = keep.k;
        applySize(keep.w, keep.h, keep.pr);
      }
    },
    setShot(name) { if (SHOTS[name]) { shotName = name; applyShot(); } },
    getShot: () => shotName,
    stats() { return { calls: stats.calls, triangles: stats.triangles, frameMs: +frameMs.toFixed(2), blades: ground.grass.geometry.instanceCount, pixelRatio: renderer.getPixelRatio(), degraded, snowCoverage: +ground.snowCoverage.toFixed(3) }; },
    dispose() { shadowField.dispose(); renderer.dispose(); },
  };

  applySpin();
  world.wonders = createWonders(world);
  finishTheme();
  world.setTimeOfIntro(1);
  world.resize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight);
  world.update(0, 0);
  // 首屏之后挑空闲把另外三种天气烘好，一次一张，不占首帧
  const idle = window.requestIdleCallback ? (f) => window.requestIdleCallback(f, { timeout: 4000 }) : (f) => setTimeout(f, 1200);
  const queue = [1, 2, 3].flatMap((i) => [() => ground.prebake(i), () => box.prebakeLidSky(i)]);
  const pump = () => { const job = queue.shift(); if (!job) return; job(); idle(pump); };
  setTimeout(() => idle(pump), 1500);
  return world;
}
