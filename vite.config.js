import { defineConfig } from 'vite';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { TITLE, SUB } from './src/app/brand.js';
import { bakeVersion, bakedVersion, BAKE_FILES } from './tools/squirrel-bake.mjs';

// 正式包只有游戏和真机自检页；开发用的几个展示页要一起打时：DEV_PAGES=1 npm run build
const dev = process.env.DEV_PAGES ? { lookdev: 'lookdev.html', audio: 'audio-test.html', props: 'props.html', wonders: 'wonders.html' } : {};
// 部署后的完整地址，例如 https://example.com/box/ 。只用在分享卡片的 og:image / og:url（抓取程序只认绝对地址）
const SITE = process.env.SITE_URL ? process.env.SITE_URL.replace(/\/*$/, '/') : '';

/** 片名、副标题从 src/app/brand.js 填进 html；没给 SITE_URL 时去掉 og:url，图用相对路径 */
const brand = {
  name: 'brand-html',
  transformIndexHtml: {
    order: 'pre',
    handler(html) {
      if (!SITE) html = html.replace(/^.*property="og:url".*\r?\n/m, '');
      return html.replaceAll('%TITLE%', TITLE).replaceAll('%SUB%', SUB).replaceAll('%SITE%', SITE || './');
    },
  },
};
/** 样式表挪到 body 末尾：放在 head 里会挡住加载屏的第一次绘制 */
const lateCss = {
  name: 'late-css',
  transformIndexHtml: {
    order: 'post',
    handler(html) {
      const tags = [];
      const rest = html.replace(/\s*<link rel="stylesheet"[^>]*>/g, (m) => { tags.push(m.trim()); return ''; });
      return tags.length ? rest.replace('</body>', tags.join('') + '</body>') : html;
    },
  },
};
/**
 * [perf·12-06] 按需加载的代码块提前一起下载：v2 启动时 music / stage / fx / 立件这些 import() 一层层才发现（下一批要等上一批执行完才请求），
 * 慢网下每层多排一轮队。这里把 v2 入口能 import() 到的块（及其依赖）都写成 <link rel="modulepreload">，和主程序同一批下载；执行时机不变。
 */
const preloadLazy = {
  name: 'preload-lazy', apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html, ctx) {
      if (!ctx.bundle || !ctx.chunk || !/v2\.html$/.test(ctx.filename || '')) return html;
      const seen = new Set(), lazy = [];
      const walk = (f, dyn) => {
        const c = ctx.bundle[f];
        if (!c || c.type !== 'chunk' || seen.has(f)) return;
        seen.add(f); if (dyn) lazy.push(f);
        for (const i of c.imports) walk(i, dyn);
        for (const d of c.dynamicImports) walk(d, true);
      };
      walk(ctx.chunk.fileName, false);
      const tags = lazy.filter((f) => !html.includes(f) && !/README-|perf-overlay-/.test(f))   // README 块只用来判断模块交付了没有，从不加载（部署时也删掉）；[p24·加载] 测速浮层只在 ?perf=show 时才要
        .map((f) => `<link rel="modulepreload" crossorigin href="./${f}">`);
      if (process.env.PRELOAD_LOG) console.log('[preload-lazy]', lazy.join(' '));
      return tags.length ? html.replace('</head>', tags.join('\n') + '\n</head>') : html;
    },
  },
};
/** 着色器写在模板字符串里，压缩器不动它的注释：打包前去掉整行注释和语句后面的行尾注释 */
const stripComments = {
  name: 'strip-comments', apply: 'build', enforce: 'pre',
  transform(code, id) {
    if (!/[\\/]src[\\/].*\.js$/.test(id)) return null;
    return { code: code.split('\n').map((l) => (/^\s*\/\//.test(l) ? '' : l.replace(/([;{},)])\s+\/\/[^`'"]*$/, '$1'))).join('\n'), map: null };
  },
};

/**
 * [p24·加载] 松鼠几何离线烘焙（tools/squirrel-bake.mjs、src/v2/companion/bake.js）：
 *   - 算本包的「源码指纹」（squirrel.js 及其依赖、N4D 资产、three 版本），写成 __SQ_BAKE_VER__ 给页面比对；
 *   - public/companion/squirrel-bake-{hi,lo}.bin 的版本不是它就当场重烘（构建、开发服务启动时各查一次，约 2 秒）。
 *   烘焙失败不挡构建：页面取不到 / 版本不符时自己退回现算（画面一样，只是慢）。
 */
const squirrelBake = (() => {
  const files = Object.values(BAKE_FILES).map((f) => path.resolve('public', f));
  const ensure = () => {
    const ver = bakeVersion();
    if (files.every((f) => bakedVersion(f) === ver)) return ver;
    const r = spawnSync(process.execPath, ['tools/squirrel-bake.mjs', '--force'], { stdio: 'inherit' });
    if (r.status !== 0) console.warn('[squirrel-bake] 烘焙失败：页面会退回现算（画面一样，只是慢）');
    return ver;
  };
  return {
    name: 'squirrel-bake',
    config(_c, { command }) {
      // 构建：版本写死进包。开发服务：源码随时在改，版本写 'dev'，由下面的中间件保证每次取到的都是按此刻源码烘的
      return { define: { __SQ_BAKE_VER__: JSON.stringify(command === 'build' ? ensure() : 'dev') } };
    },
    configureServer(server) {
      server.middlewares.use((req, _res, next) => { if (/\/companion\/squirrel-bake-(hi|lo)\.bin(\?|$)/.test(req.url || '')) ensure(); next(); });
    },
  };
})();

export default defineConfig({
  base: './',
  // [persona] 开发时 /api 转给本机的模型转发服务（npm run wish，server/wish/）；密钥只在那边，页面里没有
  server: { host: '127.0.0.1', proxy: { '/api': { target: `http://127.0.0.1:${process.env.WISH_PORT || 5290}`, changeOrigin: false } } },
  plugins: [brand, lateCss, stripComments, preloadLazy, squirrelBake],
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      input: { main: 'index.html', check: 'check.html', v2: 'v2.html', ...dev },
      output: { manualChunks: (id) => (/node_modules[\\/]three[\\/]/.test(id) ? 'three' : undefined) },
    },
  },
});
