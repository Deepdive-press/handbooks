#!/usr/bin/env node
// 深潜手册站点门禁（2026-12-05 起）：此前 push 即上线，坏链就是这么漏出去的。本脚本在部署前跑，失败则不部署。
// 用法：node .ci/site-check.mjs [站点根目录]   （默认取本文件所在仓库的根目录）
// 母版：手册工具/site-check.mjs，make-blog 每次拷贝到仓库 .ci/。只读、零依赖。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const errors = [], warns = [];
const fail = (m) => errors.push(m);
const warn = (m) => warns.push(m);
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));
// 大小写敏感的存在性检查：Windows 本地不区分大小写，GitHub Pages（Linux）区分——按真实目录项逐段比对。
// 2026-12-05 首次上 CI 就靠这个口径抓到 16 个书页链接 web3赚钱手册.html（实际文件名是 Web3赚钱手册.html，线上一直 404）
const dirCache = new Map();
const names = (dir) => { if (!dirCache.has(dir)) dirCache.set(dir, new Set(fs.readdirSync(dir))); return dirCache.get(dir); };
const existsExact = (rel) => {
  const parts = String(rel).split(/[\\/]+/).filter(Boolean);
  let cur = ROOT;
  for (const p of parts) { if (!fs.existsSync(cur) || !names(cur).has(p)) return false; cur = path.join(cur, p); }
  return true;
};
const lum = (hex) => { const f = (v) => { v = parseInt(v, 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(hex.slice(1, 3)) + 0.7152 * f(hex.slice(3, 5)) + 0.0722 * f(hex.slice(5, 7)); };
const DARK_SHAPES = ['#2f3345', '#3d3410', '#3d4256', '#4a4578'];
const SHAPES = ['rect', 'circle', 'ellipse', 'polygon', 'polyline', 'path'];

const SPECIAL = ['index.html', '404.html', 'methodology.html'];
const htmls = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html'));
const books = htmls.filter((f) => !SPECIAL.includes(f));
if (!exists('index.html')) { console.log('FAIL 缺 index.html'); process.exit(1); }
const index = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const SITE_PATH = ((index.match(/rel="canonical" href="https?:\/\/[^/]+(\/[^"]*)?\/?"/) || [])[1] || '').replace(/\/$/, '');
const toRel = (u) => { let rel = u; try { rel = decodeURIComponent(rel); } catch { /* 原样 */ } rel = rel.split('#')[0].split('?')[0]; if (SITE_PATH && rel.startsWith(SITE_PATH + '/')) rel = rel.slice(SITE_PATH.length + 1); else if (rel.startsWith('/')) rel = rel.slice(1); return rel; };

// —— 1. 站内链接：相对路径 / 站点根绝对路径 / 页内锚点 ——
let links = 0;
for (const f of htmls) {
  const raw = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const h = raw.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
  const ids = new Set([...h.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  for (const m of h.matchAll(/\s(?:href|src)="([^"]*)"/g)) {
    const u = m[1];
    if (!u || /^(https?:|mailto:|data:|javascript:|tel:)/i.test(u)) continue;
    links++;
    if (u[0] === '#') { let id = u.slice(1); try { id = decodeURIComponent(id); } catch { /* 原样 */ } if (id && !ids.has(id)) fail(`${f}: 页内锚点没有对应 id → ${u}`); continue; }
    const rel = toRel(u);
    if (!rel) continue;
    const p = path.resolve(ROOT, rel);
    if (!p.startsWith(ROOT)) { fail(`${f}: 越界链接 → ${u}`); continue; }
    if (!existsExact(rel)) fail(`${f}: 链接目标不存在（按精确大小写比对）→ ${u}`);
    else if (fs.statSync(p).isDirectory() && !existsExact(rel + '/index.html')) fail(`${f}: 链接指向没有 index.html 的目录 → ${u}`);
  }
}

// —— 2. 图表夜读覆盖（调色板盘点）：每个非浅色的文字色、每个会变色的形状色都要有对应规则；
//      压在实色形状上的字由阅读器脚本 retagNight() 运行期判定，这里只守住「静态能守的」——颜色全覆盖 + fill 已显式化 ——
function scanSvg(svg, textFills, shapeFills, bare) {
  const gstack = [];
  for (const m of svg.matchAll(/<(\/?)(rect|circle|ellipse|polygon|polyline|path|text|tspan|g)\b([^>]*?)\/?>/g)) {
    const closing = m[1] === '/', tag = m[2], attrs = m[3] || '';
    const attr = (n) => { const r = new RegExp('(^|\\s)' + n + '="([^"]*)"').exec(attrs); return r ? r[2] : null; };
    if (tag === 'g') { if (closing) gstack.pop(); else gstack.push(attr('fill') !== null); continue; }
    if (closing) continue;
    const own = attr('fill');
    if (own === null) { if (gstack.some(Boolean)) bare.push(m[0].slice(0, 80)); continue; }
    const fill = own.toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(fill)) continue;
    if (tag === 'text' || tag === 'tspan') { textFills.add(fill); continue; }
    if (DARK_SHAPES.includes(fill) || lum(fill) > 0.6) shapeFills.set(fill, (shapeFills.get(fill) || new Set()).add(tag));
  }
}

// —— 3. 书页结构 ——
const hasPdf = fs.readdirSync(ROOT).some((f) => f.endsWith('_完整版.pdf'));
for (const f of books) {
  const raw = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const h = raw.replace(/<script[\s\S]*?<\/script>/gi, '');
  const css = (h.match(/<style>([\s\S]*?)<\/style>/) || [])[1] || '';
  if ((h.match(/<h1\b/g) || []).length !== 1) fail(`${f}: h1 数量不是 1`);
  for (const [re, name] of [[/rel="canonical"/, 'canonical'], [/<html[^>]*\slang=/, 'html lang'], [/property="og:title"/, 'og:title'], [/<meta name="description"/, 'description'], [/id="rdpg"/, '阅读进度条'], [/id="fab"/, '阅读菜单'], [/id="rtmenu"/, '阅读菜单面板'], [/id="dloads"/, '下载区']]) {
    if (!re.test(h)) fail(`${f}: 缺 ${name}`);
  }
  const dl = h.match(/<div class="dloads"[\s\S]*?<\/div>/);
  if (dl) {
    for (const fmt of ['epub-wx'].concat(hasPdf ? ['pdf-full', 'pdf-mobile'] : [])) if (!dl[0].includes(`data-dl="${fmt}"`)) fail(`${f}: 下载区缺 ${fmt}`);
    for (const m of dl[0].matchAll(/href="([^"]+)"/g)) { const rel = toRel(m[1]); if (rel && !existsExact(rel)) fail(`${f}: 下载区链接目标不存在 → ${m[1]}`); }
  }
  // 样式顺序：手机端阅读控件规则必须排在桌面基础规则之后（同优先级下后者胜，写反了整段被覆盖）
  const baseAt = css.indexOf('.fab{position:fixed'), mobAt = css.lastIndexOf('.fab{right:calc(6px');
  if (baseAt < 0 || mobAt < baseAt) fail(`${f}: 手机端 .fab 规则没有排在桌面规则之后（会被覆盖）`);
  if (!css.includes('.hbar-row>span:first-child{flex:0 1 auto') || !css.includes('.hbar-val{flex:0 1 auto')) fail(`${f}: .hbar 标签/数值不可收缩（手机端会横向溢出）`);
  if (!css.includes('overflow-wrap:break-word')) fail(`${f}: 缺 overflow-wrap:break-word（长网址会撑破版心）`);
  // 宽表格必须在滚动容器里（手机端单本最多 7 张表撑破版心，最宽 616px）
  const tN = (raw.match(/<table\b/g) || []).length, wrappedN = (raw.match(/<div class="tscroll"><!--ts--><table/g) || []).length;
  if (tN !== wrappedN) fail(`${f}: ${tN} 张表格里有 ${tN - wrappedN} 张没包进 .tscroll 滚动容器（手机端撑破版心）→ 跑 node restyle-books.js`);
  if (!css.includes('.tscroll{max-width:100%')) fail(`${f}: 缺 .tscroll 样式`);
  // 夜读图表：压色字的判定在运行期（retagNight），静态不许再有构建期标记
  if (raw.includes(' class="nvk"')) fail(`${f}: 残留构建期 class="nvk"（已改运行期判定，静态标记会误伤条外标签）→ 跑 node restyle-books.js`);
  if (!/function retagNight\(\)/.test(raw) || !raw.includes('if(pref.night)retagNight();')) fail(`${f}: 阅读器脚本缺 retagNight（夜读图表压色字的运行期判定）`);
  if (!css.includes('svg text.nvk') || !css.includes('svg tspan.nvk')) fail(`${f}: 缺 .nvk 夜读规则`);
  const textFills = new Set(), shapeFills = new Map(), bare = [];
  for (const sm of h.matchAll(/<svg\b[\s\S]*?<\/svg>/gi)) scanSvg(sm[0], textFills, shapeFills, bare);
  for (const c of textFills) if (lum(c) <= 0.6 && !css.includes(`text[fill="${c}" i]`)) fail(`${f}: 图表文字色 ${c} 没有夜读规则（夜间看不清）→ 在 restyle-books.js 的 SVG_DARK_* / SVG_TEXT_NIGHT 里补上`);
  for (const [c, tags] of shapeFills) for (const t of tags) if (!css.includes(`${t}[fill="${c}" i]`)) fail(`${f}: 图表形状色 ${c}（${t}）没有夜读规则 → 在 restyle-books.js 的 SVG_DARK_INK / SVG_PANELS 里补上`);
  if (bare.length) fail(`${f}: ${bare.length} 个 SVG 元素从 <g fill> 继承颜色、没有显式 fill（夜读规则摸不到）→ 跑 node restyle-books.js；首个：${bare[0]}`);
}

// —— 4. 首页 ——
const cells = (index.match(/class="cell"/g) || []).length;
if (cells !== books.length) fail(`index.html: 书卡 ${cells} 个 ≠ 书页 ${books.length} 个`);
const gcOn = index.includes('goatcounter.com/count'), saysStats = index.includes('匿名访问统计');
if (gcOn !== saysStats) fail(`index.html: 统计脚本${gcOn ? '已' : '未'}启用，页脚却${saysStats ? '声称' : '没提'}使用匿名访问统计——两处必须一致`);
if (gcOn && !index.includes('stats.js')) fail('index.html: 统计已启用但没引用 stats.js');
const logo = (index.match(/class="blogo" src="([^"?]+)/) || [])[1];
if (!logo || !existsExact(logo)) fail('index.html: logo 文件不存在');
else if (fs.statSync(path.join(ROOT, logo)).size > 60 * 1024) fail(`index.html: logo ${logo} 超过 60KB（2.2MB 的 logo 曾把首页拖到 100 秒）`);

// —— 5. 资源预算：根目录 >3MB 的只能是 pdf/epub/zip；字体 ≤1MB；封面 webp ≤120KB ——
for (const e of fs.readdirSync(ROOT, { withFileTypes: true })) {
  if (!e.isFile()) continue;
  const s = fs.statSync(path.join(ROOT, e.name)).size;
  if (s > 3 * 1048576 && !/\.(pdf|epub|zip)$/i.test(e.name)) fail(`根目录大文件 ${e.name}（${(s / 1048576).toFixed(1)}MB）：图片/字体类不应超过 3MB`);
}
for (const dir of ['fonts', 'covers']) {
  if (!exists(dir)) continue;
  for (const name of fs.readdirSync(path.join(ROOT, dir))) {
    const s = fs.statSync(path.join(ROOT, dir, name)).size;
    if (dir === 'fonts' && s > 1048576) fail(`fonts/${name} 超过 1MB`);
    if (dir === 'covers' && /\.webp$/i.test(name) && s > 120 * 1024) fail(`covers/${name} 超过 120KB`);
  }
}

// —— 6. 部署件与清单里的 URL ——
for (const f of ['.nojekyll', 'robots.txt', 'sitemap.xml', 'feed.xml', 'llms.txt', '.github/workflows/deploy.yml']) if (!existsExact(f)) fail(`缺部署件 ${f}`);
for (const f of ['sitemap.xml', 'feed.xml', 'llms.txt']) {
  const t = fs.readFileSync(path.join(ROOT, f), 'utf8');
  for (const m of t.matchAll(/https?:\/\/[^/\s"<>)]+(\/[^"<>\s)]*)/g)) {
    let rel = m[1]; try { rel = decodeURIComponent(rel.split('#')[0].split('?')[0]); } catch { /* 原样 */ }
    if (SITE_PATH ? !rel.startsWith(SITE_PATH) : !rel.startsWith('/')) continue;
    rel = rel.slice(SITE_PATH.length);
    if (rel && !existsExact(rel)) fail(`${f}: 指向不存在的文件（按精确大小写比对）→ ${m[0]}`);
  }
}

if (warns.length) warns.forEach((w) => console.log('WARN ' + w));
if (errors.length) {
  errors.slice(0, 80).forEach((e) => console.log('FAIL ' + e));
  console.log(`SITE_CHECK_FAIL ${errors.length} 处问题`);
  process.exit(1);
}
console.log(`SITE_CHECK_OK ${htmls.length} 个页面 · ${books.length} 本书 · ${links} 条站内链接与锚点`);
