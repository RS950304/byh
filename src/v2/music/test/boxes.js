// 试听用的合成盒子（第六轮音乐深化）：给 render-demo.mjs --score 用。岛坐标极坐标，θ = atan2(z, x)，第 k 拍在 θ = k·2π/32。
//   minorBox：雪多于草 → A 小调五声；雪地上有一片冰湖（宽水）和一条小路，12 件立件。
//   sparseBox：新手刚上手的样子：刷了一半草、一小片雪，只摆了 4 件立件，后面三段没刷（留白）。
const TAU = Math.PI * 2;
const norm = (a) => ((a % TAU) + TAU) % TAU;
const seg = (th) => Math.floor(norm(th) / (TAU / 8));   // 0..7，第 s 段 = 第 4s..4s+3 拍附近

export function minorBox() {
  return {
    speed: 1,
    ground: {
      sample(r, th) {
        const s = seg(th);
        if (s === 2) return { type: r < 5.2 ? 'water' : 'snow', terrace: false };        // 冰湖
        if (s === 5) return { type: r > 2.5 ? 'path' : 'snow', terrace: false };         // 雪里一条路
        if (s === 6) return { type: r < 3.5 ? 'grass' : 'snow', terrace: r < 2.4 };      // 一小块草台地
        return { type: 'snow', terrace: s === 0 && r < 2.6 };
      },
    },
    props: [
      { id: 'm1', kind: 'snowman', step: 0, band: 4 },
      { id: 'l1', kind: 'lamp', step: 3, band: 6 },
      { id: 't1', kind: 'tree', step: 6, band: 5 },
      { id: 's1', kind: 'stone', step: 9, band: 2 },
      { id: 's2', kind: 'stone', step: 10, band: 3 },
      { id: 'm2', kind: 'snowman', step: 13, band: 5 },
      { id: 'l2', kind: 'lamp', step: 14, band: 4 },
      { id: 't2', kind: 'tree', step: 18, band: 3 },
      { id: 's3', kind: 'stone', step: 21, band: 1 },
      { id: 'l3', kind: 'lamp', step: 24, band: 7 },
      { id: 'm3', kind: 'snowman', step: 27, band: 3 },
      { id: 't3', kind: 'tree', step: 30, band: 6 },
    ],
  };
}

export function sparseBox() {
  return {
    speed: 1,
    ground: {
      sample(r, th) {
        const s = seg(th);
        if (s <= 3) return { type: r < 6 ? 'grass' : 'none', terrace: false };
        if (s === 4) return { type: r < 4.5 ? 'snow' : 'none', terrace: false };
        return { type: 'none', terrace: false };
      },
    },
    props: [
      { id: 't1', kind: 'tree', step: 2, band: 3 },
      { id: 'l1', kind: 'lamp', step: 8, band: 5 },
      { id: 'm1', kind: 'snowman', step: 17, band: 4 },
      { id: 's1', kind: 'stone', step: 25, band: 2 },
    ],
  };
}

/** 压力测试：36 件立件（每拍一件多，音高带轮着变）+ 全岛刷满（台地多），看会不会削波、立件音有没有被挤掉 */
export function denseBox() {
  const kinds = ['lamp', 'stone', 'snowman', 'tree'];
  const props = [];
  for (let i = 0; i < 36; i++) props.push({ id: 'd' + i, kind: kinds[i % 4], step: (i * 7) % 32, band: (i * 3) % 8 });
  return {
    speed: 1,
    ground: { sample(r, th) { const s = seg(th); return { type: ['grass', 'flower', 'snow', 'water', 'grass', 'path', 'grass', 'water'][s], terrace: r < 3.5 }; } },
    props,
  };
}
