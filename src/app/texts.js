// 名牌与图鉴文案。名字以 core 的 RULES / WONDERS 为准，这里只补「一句话」（每句不超过 12 个字）。
// 依据：docs/系统设计评审.md 2.3、2.5、5.1、5.3；美术圣经 10.3（避免用「亮」字形容暖石）。

/** 反应：名字 · 一句话；attrs 是名牌左端两枚属性小图标 */
export const REACTION_TEXT = {
  N1: { name: '融雪', line: '雪记得灯的温度', attrs: ['warm', 'cold'] },
  N2: { name: '结冰', line: '水面屏住了呼吸', attrs: ['cold', 'water'] },
  N3: { name: '滋长', line: '喝了水，多唱一个音', attrs: ['water', 'live'] },
  N4: { name: '挂霜', line: '冰做的铃，声音更脆', attrs: ['cold', 'live'] },
  N5: { name: '点亮', line: '光会一棵一棵传下去', attrs: ['light', 'live'] },
  N6: { name: '暖意', line: '暖让音拖得更长', attrs: ['warm', 'live'] },
  N7: { name: '传热', line: '石头替灯多走了一步', attrs: ['warm', 'stone'] },
  N8: { name: '映光', line: '冰是一面镜子', attrs: ['light', 'cold'] },
  N9: { name: '风带声', line: '风把声音带回来一次', attrs: ['wind', 'live'] },
  N10: { name: '拆礼物', line: '迟半拍，才肯露面', attrs: ['secret', 'live'] },
  N11: { name: '泉眼', line: '水自己数起了拍子', attrs: ['stone', 'water'] },
  N12: { name: '倒影', line: '水里也有一颗星', attrs: ['light', 'water'] },
};

/** 奇观：名字 · 一句话 · 谜面（图鉴里用，评审 5.3） */
export const WONDER_TEXT = {
  W1: { name: '节日树', line: '长高、照亮、落满雪', riddle: '三个愿望落在同一棵树上：长高、被照亮、一场雪。', needs: ['N3', 'N5', 'N4'] },
  W2: { name: '极光', line: '冷光铺满一面长镜', riddle: '冷的光，要一整段连着的镜子，四面才够长。', needs: ['N2', 'N8'] },
  W3: { name: '流星雨', line: '星星在同一刻开口', riddle: '让四颗星星在同一刻开口。', needs: [] },
  W4: { name: '温泉', line: '两块热石头围出的泉', riddle: '一块石头的热不够，两块一起，才围得住。', needs: ['N7', 'N11'] },
};

/** 图鉴里没发现的反应：发现 6 条后浮出的半句谜面。只给一种心情，不给做法、不点名东西 */
export const REACTION_RIDDLE = {
  N1: '有些白，坐不住了……',
  N2: '忽然不说话了……',
  N3: '渴了很久，想再高一点……',
  N4: '打了个寒噤，嗓子更尖……',
  N5: '它也想当一盏灯……',
  N6: '夜里有人绕着它跳舞……',
  N7: '不会走路的，替谁送信……',
  N8: '先静下来，才照得见……',
  N9: '话说完了，又回来半句……',
  N10: '一直在等一个邻居……',
  N11: '被硌了一下，就停不住……',
  N12: '抬头一个，低头又一个……',
};

/** 放不上、连不上时手指旁的短句；大写的是 core 的错误码 */
export const REFUSE_TEXT = {
  crowded: '太挤了，换个地方',
  full: '放满 36 样了',
  center: '这里要离中间远一点',
  off: '要放在盘子里',
  taken: '这里已经有了',
  WIRE_CYCLE: '绕成圈了',
  WIRE_DUPLICATE: '已经有一根了',
  CAPACITY_WIRES: '满 8 根了',
  WIRE_SELF: '没碰到东西',
  WIRE_ENDPOINT: '没碰到东西',
  empty: '先从下面挑一样',
  wireStart: '没碰到东西，从一样东西上拉',
  wireEnd: '没碰到东西，拉到另一样上',
  eraseNone: '这里没有东西可擦',
};

/** 奇观「差一点」：只差一步时说的短句，轮着用。不点名缺什么、不说怎么做 */
export const NEAR_LINE = {
  W1: ['它好像还有一个愿望', '只差一样，它就圆满了'],
  W2: ['这面镜子，还想再长一点', '它们手拉着手，还空着一只'],
  W3: ['它们好像在等第四个', '三个人，合唱还缺一把嗓子'],
  W4: ['它有点暖了，又不够暖', '一个人的热，围不住它'],
};

/** 四种天气的一句话，顺序同 core 的 THEMES */
export const THEME_LINE = ['安静的一夜', '天快亮了', '雪把声音盖住', '草都绿了'];

/** 图鉴回放：盘上没有这条反应时演的最小例子。格位是「圈, 离正前方几拍」；last 最后放下 */
const E = (kind, ring, d) => ({ kind, ring, d });
export const EXAMPLES = {
  N1: { base: [E('snow', 3, 0)], last: E('lamp', 3, 1) },
  N2: { base: [E('pond', 3, 0)], last: E('snow', 3, 1) },
  N3: { base: [E('bell', 3, 0)], last: E('pond', 3, 1) },
  N4: { base: [E('pine', 3, 0)], last: E('snow', 3, 1) },
  N5: { base: [E('pine', 3, 0)], last: E('star', 3, 1) },
  N6: { base: [E('shroom', 3, 0)], last: E('lamp', 3, 1) },
  N7: { base: [E('stone', 3, 0)], last: E('lamp', 3, 1) },
  N8: { base: [E('pond', 3, 0), E('snow', 3, -1)], last: E('star', 3, 1) },
  N9: { base: [E('bell', 3, 0)], last: E('mill', 3, 1) },
  N10: { base: [E('gift', 3, 0)], last: E('bell', 3, 1) },
  N11: { base: [E('pond', 3, 0)], last: E('stone', 3, 1) },
  N12: { base: [E('pond', 3, 0)], last: E('star', 3, 1) },
  W1: { base: [E('pine', 3, 0), E('star', 3, 1), E('pond', 4, -1)], last: E('snow', 2, 1) },
  W2: { base: [E('pond', 3, -1), E('pond', 3, 0), E('pond', 3, 1), E('pond', 3, 2), E('snow', 2, 0), E('snow', 2, 2)], last: E('star', 4, 0) },
  W3: { base: [E('star', 1, 0), E('star', 3, 0), E('star', 5, 0)], last: E('star', 7, 0) },
  W4: { base: [E('pond', 3, 0), E('stone', 3, -1), E('stone', 3, 1)], last: E('lamp', 2, 0) },
};

/** 属性中文名（图标说明用） */
export const ATTR_NAME = { live: '生', stone: '石', warm: '暖', light: '光', cold: '冷', water: '水', wind: '风', secret: '藏' };

/** 抽屉与按钮的两字说明（长按或悬停时出现） */
export const BUTTON_TIP = {
  undo: '撤销', redo: '重做', erase: '橡皮', wire: '拉线', speed: '速度', scale: '音阶',
  songs: '曲子', boxes: '盒子', labels: '圈拍', weather: '天气', journal: '图鉴', drawer: '抽屉', play: '播放',
};
