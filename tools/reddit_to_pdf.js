#!/usr/bin/env node
// Save all posts of a subreddit (no comments) as one PDF, oldest first.
//
//   npm i playwright && npx playwright install chromium   (first time)
//   node tools/reddit_to_pdf.js [subreddit link]
//
// Writes <subreddit>.pdf next to this script, replacing the previous one, so
// running it again is how to update. Reads Reddit's JSON listing, 100 posts at
// a time; Reddit lists about the 1000 newest posts at most.
//
// If Reddit refuses, it asks you to log in in the browser window. The login is
// kept in the folder reddit-profile, so treat that folder like a password.
// Messages also go to reddit_to_pdf.log, for scheduled runs.
const fs = require('fs');
const path = require('path');
const readline = require('readline/promises');
const { chromium } = require('playwright');

const link = new URL(process.argv[2] || 'https://www.reddit.com/r/GTA6_playbook/');
const sub = (link.pathname.match(/^\/r\/([^/]+)/) || [])[1];
if (!sub) { console.error('The link must contain /r/<subreddit>'); process.exit(2); }

const log = text => {
  console.log(text);
  fs.appendFileSync(path.join(__dirname, 'reddit_to_pdf.log'), `${new Date().toLocaleString()}  ${text}\n`);
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function getPage(page, after) {
  const url = `${link.origin}/r/${sub}/new.json?limit=100&raw_json=1${after ? `&after=${after}` : ''}`;
  let problem;
  for (let tries = 0; tries < 4; tries++) {
    try {
      const res = await page.goto(url, { timeout: 60000 });
      const text = await res.text();
      if (res.ok() && text.startsWith('{')) return JSON.parse(text).data;
      problem = `Reddit answered ${res.status()}`;
    } catch (e) {
      problem = e.message.split('\n')[0];
    }
    if (tries === 3) break;
    if (/ 429$/.test(problem)) {
      log('Reddit asks to slow down, waiting a minute...');
      await sleep(60000);
    } else if (process.stdin.isTTY) {
      log(problem);
      await page.goto(`${link.origin}/login/`, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      await rl.question('Log in to Reddit in the browser window, then come back here and press Enter. ');
      rl.close();
    } else {
      await sleep(5000);
    }
  }
  throw new Error(`Could not read the posts: ${problem}`);
}

function images(p) {
  if (p.gallery_data && p.media_metadata) {
    return p.gallery_data.items.map(i => p.media_metadata[i.media_id]?.s).map(s => s && (s.u || s.gif)).filter(Boolean);
  }
  if (p.is_self) return []; // its images are links in the text, see body()
  const preview = p.preview?.images?.[0]?.source?.url;
  if (preview) return [preview];
  return /\.(png|jpe?g|gif|webp)(\?|$)/i.test(p.url || '') ? [p.url] : [];
}

function body(p) {
  return (p.selftext_html || '')
    // Reddit gives images in the text as plain links to the picture.
    .replace(/<a href="(https:\/\/(?:preview|i)\.redd\.it\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g,
      (_, src, text) => `<img src="${src}">${text.startsWith('http') ? '' : `<small>${text}</small>`}`)
    .replace(/href="\//g, 'href="https://www.reddit.com/');
}

function article(post) {
  const p = post.crosspost_parent_list?.[0] || post; // a crosspost's content is in the original
  const gallery = images(p);
  const outside = !p.is_self && !p.gallery_data && p.url && !/\/\/i\.redd\.it\//.test(p.url);
  const date = new Date(post.created_utc * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  return `<article id="${esc(post.id)}"><h2>${esc(post.title)}</h2>
<p class="by">u/${esc(post.author)} · ${date}${post.link_flair_text ? ` · ${esc(post.link_flair_text)}` : ''}
 · <a href="https://www.reddit.com${esc(post.permalink)}">open on Reddit</a></p>
${outside ? `<p>${p.is_video ? 'Video' : 'Link'}: <a href="${esc(p.url)}">${esc(p.url)}</a></p>` : ''}
${gallery.map(src => `<img src="${esc(src)}">`).join('\n')}
${body(p)}</article>`;
}

const html = posts => `<!DOCTYPE html><html><head><meta charset="utf-8"><title>r/${esc(sub)}</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src *; style-src 'unsafe-inline'">
<meta name="referrer" content="no-referrer"><style>
body{font:11pt/1.45 system-ui,sans-serif;color:#111;overflow-wrap:anywhere}
h1{margin-top:0} h2{margin:0;font-size:16pt;line-height:1.25} h2,.by{break-after:avoid}
.by,small{color:#666;font-size:9pt} a{color:#0645ad}
article{border-top:2px solid #ccc;padding-top:14px;margin-top:26px}
img{display:block;max-width:100%;max-height:240mm;margin:10px auto;break-inside:avoid}
pre{white-space:pre-wrap;background:#f4f4f4;padding:8px} blockquote{border-left:3px solid #ccc;margin-left:0;padding-left:12px}
table{border-collapse:collapse} td,th{border:1px solid #ccc;padding:3px 7px}
nav{break-after:page}</style></head><body><nav><h1>r/${esc(sub)}</h1>
<p class="by">${posts.length} posts, saved ${new Date().toLocaleDateString('en-GB')}</p><ol>
${posts.map(p => `<li><a href="#${esc(p.id)}">${esc(p.title)}</a></li>`).join('\n')}</ol></nav>
${posts.map(article).join('\n')}</body></html>`;

(async () => {
  const browser = await chromium.launchPersistentContext(path.join(__dirname, 'reddit-profile'),
    { headless: false, viewport: { width: 1000, height: 900 } });
  try {
    const page = browser.pages()[0] || await browser.newPage();
    await page.goto(`${link.origin}/r/${sub}/`, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    const posts = new Map();
    let after;
    do {
      const data = await getPage(page, after);
      for (const { data: p } of data.children) posts.set(p.id, p);
      log(`Read ${posts.size} posts`);
      after = data.after;
      if (after) await sleep(1000);
    } while (after);
    if (!posts.size) throw new Error(`No posts in r/${sub}`);

    log('Loading pictures and making the PDF...');
    await page.goto('about:blank');
    const sorted = [...posts.values()].sort((a, b) => a.created_utc - b.created_utc);
    await page.setContent(html(sorted), { timeout: 600000 })
      .catch(() => log('Some pictures took too long, going on without them'));
    const bad = await page.evaluate(() => [...document.images].filter(i => !i.naturalWidth).map(i => i.src));
    if (bad.length) log(`${bad.length} of the pictures did not load, for example:\n${bad.slice(0, 5).join('\n')}`);
    const out = path.join(__dirname, `${sub}.pdf`);
    await page.pdf({
      path: out, format: 'A4', printBackground: true,
      margin: { top: '14mm', bottom: '14mm', left: '12mm', right: '12mm' },
    });
    log(`Done: ${posts.size} posts in ${out}`);
  } finally {
    await browser.close();
  }
})().catch(e => { log(`Failed: ${e.message}`); process.exit(1); });
