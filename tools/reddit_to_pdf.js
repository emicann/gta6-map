#!/usr/bin/env node
// Save all posts of a subreddit (no comments) as one PDF, oldest first.
//
//   npm i playwright pdf-lib && npx playwright install chromium   (first time)
//   node tools/reddit_to_pdf.js [subreddit link] [--more]
//
// Writes <subreddit>.pdf next to this script, replacing the previous one, so
// running it again is how to update. It reads Reddit's normal pages: first the
// "new" feed, then each post it doesn't know yet. Posts already read are kept
// in <subreddit>.json; delete that file to read everything again. Reddit lists
// about the 1000 newest posts at most. --more gets past that: it also goes
// through the top, hot and controversial lists and one list per flair, each
// with its own limit. Once is enough, as posts already read are kept.
//
// Pictures are shrunk and kept in the folder <subreddit>-pictures, so that the
// next run doesn't download them again.
//
// If Reddit shows no posts, it asks you to log in in the browser window. The login is
// kept in the folder reddit-profile, so treat that folder like a password.
// Messages also go to reddit_to_pdf.log, for scheduled runs.
const fs = require('fs');
const path = require('path');
const readline = require('readline/promises');
const { createHash } = require('crypto');
const { chromium } = require('playwright');
let pdfLib;
try { pdfLib = require('pdf-lib'); } catch {
  console.error('One part is missing. Run this once, then try again:\n\n  npm i pdf-lib\n');
  process.exit(2);
}
const { PDFDocument, PDFName, PDFDict, PDFArray } = pdfLib;

const more = process.argv.includes('--more');
const link = new URL(process.argv.slice(2).find(a => !a.startsWith('--')) || 'https://www.reddit.com/r/GTA6_playbook/');
const sub = (link.pathname.match(/^\/r\/([^/]+)/) || [])[1];
if (!sub) { console.error('The link must contain /r/<subreddit>'); process.exit(2); }

const log = text => {
  console.log(text);
  fs.appendFileSync(path.join(__dirname, 'reddit_to_pdf.log'), `${new Date().toLocaleString()}  ${text}\n`);
};
const MINUTE = 60000;
// Reddit's last answer to opening a page. Chromium throws on an error answer
// without a body, so the status has to be picked up on the side.
let last = {};
const watch = page => page.on('response', res => {
  if (res.request().isNavigationRequest() && res.frame() === page.mainFrame()) last = { status: res.status(), headers: res.headers() };
});
// Wait as long as Reddit asks, or longer each time if it doesn't say.
async function backOff(times) {
  const asked = Number(last.headers?.['retry-after'] || last.headers?.['x-ratelimit-reset']) || 0;
  const minutes = Math.min(30, Math.max(asked / 60, [1, 2, 5, 10, 15][times] || 15));
  log(`Reddit refused (${last.status || 'no answer'}). Waiting ${Math.ceil(minutes)} min, then going on by itself...`);
  await sleep(minutes * MINUTE);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Open one of the subreddit's feeds. If no posts show up, ask for a login if allowed.
async function openFeed(page, feed, ask) {
  for (let tries = 0; ; tries++) {
    let problem;
    last = {};
    try {
      await page.goto(`${link.origin}/r/${sub}/${feed}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.locator('shreddit-post').first().waitFor({ state: 'attached', timeout: 20000 });
      return;
    } catch (e) {
      const text = (await page.locator('body').innerText().catch(() => '')).trim().replace(/\s+/g, ' ').slice(0, 200);
      problem = `No posts at ${page.url()} - the page says: ${text || e.message.split('\n')[0]}`;
    }
    if (last.status === 429 && tries < 5) { await backOff(tries); continue; }
    if (!ask || tries >= 3 || !process.stdin.isTTY) throw new Error(problem);
    log(problem);
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    await rl.question('In the browser window, log in or pass the check until you see Reddit. Then press Enter here. ');
    rl.close();
  }
}

// Scroll the feed to its end, or to posts we already have if stopEarly is set.
// Returns the posts' paths and adds the flairs it sees to the given set.
async function listPosts(page, known, stopEarly, flairs) {
  const found = new Set();
  const start = `/r/${sub}/comments/`.toLowerCase();
  for (let idle = 0; idle < 10;) {
    const before = found.size;
    const links = await page.locator('shreddit-post').evaluateAll(posts => posts.map(p => [p.getAttribute('permalink'),
      p.querySelector('shreddit-post-flair')?.textContent.trim().replace(/\s+/g, ' ')]));
    for (const [l, flair] of links) {
      if (!l || !l.toLowerCase().startsWith(start)) continue;
      found.add(l);
      if (flair) flairs.add(flair);
    }
    if (found.size > before) { idle = 0; log(`Found ${found.size} posts`); } else idle++;
    if (stopEarly && [...found].filter(l => known[l]).length >= 10) break;
    await page.evaluate(() => { window.scrollBy(0, -300); window.scrollTo(0, document.body.scrollHeight); });
    await page.waitForTimeout(1500);
  }
  return [...found];
}

// Runs in a blank page: pick the post out of a Reddit page's HTML.
function extract({ source, base }) {
  const doc = new DOMParser().parseFromString(source, 'text/html');
  const post = doc.querySelector('shreddit-post');
  if (!post) return null;
  const abs = u => { try { return new URL(u, base).href; } catch { return ''; } };
  const biggest = img => {
    const set = (img.getAttribute('srcset') || img.getAttribute('data-lazy-srcset') || '')
      .split(/,\s+/).map(x => x.trim().split(/\s+/)).filter(x => x[0])
      .sort((a, b) => parseFloat(b[1] || 0) - parseFloat(a[1] || 0));
    return abs(set[0]?.[0] || img.getAttribute('src') || img.getAttribute('data-lazy-src') || '');
  };
  const get = name => post.getAttribute(name) || '';
  const type = get('post-type');
  const href = abs(get('content-href'));

  // The same picture can appear twice, as itself and as a blurred background.
  const pictures = new Map();
  const add = src => { if (/^https?:/.test(src)) { const k = new URL(src).pathname; if (!pictures.has(k)) pictures.set(k, src); } };
  if (type === 'image' && /\.(png|jpe?g|gif|webp)(\?|$)/i.test(href)) add(href);
  else {
    const media = post.querySelector('[slot="post-media-container"]');
    const gallery = post.querySelector('gallery-carousel');
    for (const img of (gallery || media)?.querySelectorAll(gallery ? 'li img' : 'img') || []) {
      if (!/background/.test(img.className)) add(biggest(img));
    }
    const poster = post.querySelector('shreddit-player, shreddit-player-2, video')?.getAttribute('poster');
    if (poster) add(abs(poster));
  }

  // Copy the text, keeping only plain formatting, links and pictures.
  const text = post.querySelector('[slot="text-body"]');
  let body = '';
  if (text) {
    const keep = /^(P|H[1-6]|UL|OL|LI|STRONG|B|EM|I|DEL|S|SUP|SUB|CODE|PRE|BLOCKQUOTE|TABLE|THEAD|TBODY|TR|TD|TH|BR|HR|FIGURE|FIGCAPTION)$/;
    const copy = from => {
      const out = document.createDocumentFragment();
      for (const n of from.childNodes) {
        if (n.nodeType === 3) out.append(n.data);
        if (n.nodeType !== 1 || /^(SCRIPT|STYLE|TEMPLATE|BUTTON|SVG|NOSCRIPT)$/i.test(n.tagName)) continue;
        let el = out;
        if (n.tagName === 'IMG') { el = document.createElement('img'); el.setAttribute('src', biggest(n)); out.append(el); continue; }
        if (n.tagName === 'A') {
          el = document.createElement('a');
          const to = abs(n.getAttribute('href') || '');
          if (/^https?:/.test(to)) el.setAttribute('href', to);
        } else if (keep.test(n.tagName)) el = document.createElement(n.tagName);
        el.append(copy(n));
        if (el !== out) out.append(el);
      }
      return out;
    };
    const box = document.createElement('div');
    box.append(copy(text));
    body = box.innerHTML;
  }
  return {
    title: get('post-title') || post.querySelector('[slot="title"]')?.textContent.trim() || '',
    author: get('author'), created: get('created-timestamp'),
    flair: post.querySelector('shreddit-post-flair')?.textContent.trim().replace(/\s+/g, ' ') || '',
    video: type === 'video',
    href: /^(text|image|gallery|)$/.test(type) ? '' : href,
    pictures: [...pictures.values()], body,
  };
}

async function readPost(page, blank, permalink) {
  const base = link.origin + permalink;
  last = {};
  const res = await page.goto(base, { waitUntil: 'commit', timeout: MINUTE });
  if (!res.ok()) throw new Error(`Reddit answered ${res.status()}`);
  const post = await blank.evaluate(extract, { source: await res.text(), base });
  if (post) return post;
  await page.locator('shreddit-post').first().waitFor({ state: 'attached', timeout: 20000 });
  return blank.evaluate(extract, { source: await page.content(), base });
}

// Also how the contents page finds the page a post starts on, see makePdf().
const postUrl = p => `https://www.reddit.com${p.permalink}#post`;

function article(p) {
  const date = new Date(p.created);
  const by = [p.author && `u/${esc(p.author)}`,
    isNaN(date) ? '' : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
    esc(p.flair), `<a href="${esc(postUrl(p))}">open on Reddit</a>`];
  return `<article><h2>${esc(p.title)}</h2>
<p class="by">${by.filter(Boolean).join(' · ')}</p>
${p.href ? `<p>${p.video ? 'Video' : 'Link'}: <a href="${esc(p.href)}">${esc(p.href)}</a></p>` : ''}
${p.pictures.map(src => `<img src="${esc(src)}">`).join('\n')}
${p.body}</article>`;
}

const html = content => `<!DOCTYPE html><html><head><meta charset="utf-8"><title>r/${esc(sub)}</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src * data:; style-src 'unsafe-inline'">
<meta name="referrer" content="no-referrer"><style>
body{font:11pt/1.45 system-ui,sans-serif;color:#111;overflow-wrap:anywhere}
h1{margin-top:0} h2{margin:0;font-size:16pt;line-height:1.25} h2,.by{break-after:avoid}
.by,small{color:#666;font-size:9pt} a{color:#0645ad}
article{border-top:2px solid #ccc;padding-top:14px;margin-top:26px}
img{display:block;max-width:100%;max-height:240mm;margin:10px auto;break-inside:avoid}
pre{white-space:pre-wrap;background:#f4f4f4;padding:8px} blockquote{border-left:3px solid #ccc;margin-left:0;padding-left:12px}
table{border-collapse:collapse} td,th{border:1px solid #ccc;padding:3px 7px}
</style></head><body>${content}</body></html>`;

// Runs in a blank page: make a picture a JPEG of at most 1400 x 2800 pixels.
async function shrink(base64) {
  const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes]));
  const scale = Math.min(1, 1400 / bitmap.width, 2800 / bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.8).split(',')[1];
}

const srcs = content => [...content.matchAll(/<img src="([^"]+)"/g)].map(m => m[1]);

// Download the pictures that aren't there yet. Returns a function that puts
// the saved pictures into a piece of HTML.
async function getPictures(browser, blank, articles) {
  const dir = path.join(__dirname, `${sub}-pictures`);
  fs.mkdirSync(dir, { recursive: true });
  const file = src => path.join(dir, `${createHash('sha1').update(src).digest('hex')}.jpg`);
  const todo = [...new Set(articles.flatMap(srcs))].filter(src => !fs.existsSync(file(src)));
  const total = todo.length;
  log(`${total} pictures to download`);
  let done = 0;
  const bad = [];
  const worker = async () => {
    for (let src; (src = todo.shift());) {
      try {
        // Without this header, i.redd.it answers with a web page.
        const res = await browser.request.get(src.replace(/&amp;/g, '&'), { headers: { accept: 'image/*' }, timeout: 60000 });
        if (!res.ok()) throw new Error(`status ${res.status()}`);
        const jpeg = await blank.evaluate(shrink, (await res.body()).toString('base64'));
        fs.writeFileSync(file(src), Buffer.from(jpeg, 'base64'));
      } catch (e) {
        bad.push(`${src} (${e.message.split('\n')[0]})`);
      }
      if (++done % 50 === 0) log(`Downloaded ${done} of ${total}`);
    }
  };
  await Promise.all([1, 2, 3, 4].map(worker));
  if (bad.length) log(`${bad.length} of the pictures did not load, for example:\n${bad.slice(0, 5).join('\n')}`);
  return content => content.replace(/<img src="([^"]+)"/g, (_, src) => fs.existsSync(file(src))
    ? `<img src="data:image/jpeg;base64,${fs.readFileSync(file(src)).toString('base64')}"` : '<img alt="[picture missing]"');
}

// Chromium fails on very big PDFs, so print a few posts at a time and join them.
async function makePdf(blank, posts, articles, fill) {
  const print = async content => {
    await blank.setContent(html(content), { timeout: 120000 });
    await blank.evaluate(() => Promise.all([...document.images].map(i => i.decode().catch(() => {}))));
    return PDFDocument.load(await blank.pdf({
      format: 'A4', printBackground: true,
      margin: { top: '14mm', bottom: '14mm', left: '12mm', right: '12mm' },
    }));
  };
  const all = await PDFDocument.create();
  const add = async part => {
    for (const page of await all.copyPages(part, part.getPageIndices())) all.addPage(page);
  };
  const printPosts = async list => {
    let part;
    try {
      part = await print(list.map(fill).join('\n'));
    } catch (e) {
      if (list.length > 1) {
        const half = list.length >> 1;
        await printPosts(list.slice(0, half));
        return printPosts(list.slice(half));
      }
      log(`A post was too big, adding it without pictures: ${e.message.split('\n')[0]}`);
      part = await print(list[0].replace(/<img[^>]*>/g, '<p>[picture left out]</p>'));
    }
    await add(part);
  };

  const toc = 'https://contents.invalid/';
  await add(await print(`<h1>r/${esc(sub)}</h1>
<p class="by">${posts.length} posts, saved ${new Date().toLocaleDateString('en-GB')}</p><ol>
${posts.map((p, i) => `<li><a href="${toc}${i}">${esc(p.title)}</a></li>`).join('\n')}</ol>`));
  for (let i = 0; i < articles.length; i += 25) {
    await printPosts(articles.slice(i, i + 25));
    if (i && i % 200 === 0) log(`Added ${i} of ${articles.length} posts to the PDF`);
  }

  // Every post has a link to itself under its title: that tells where it starts.
  // Use it to make the contents lead to the right pages.
  const starts = new Map();
  const entries = [];
  for (const page of all.getPages()) {
    const annots = page.node.Annots();
    for (let i = 0; annots && i < annots.size(); i++) {
      const annot = annots.lookup(i, PDFDict);
      const uri = annot.lookupMaybe(PDFName.of('A'), PDFDict)?.lookup(PDFName.of('URI'))?.decodeText?.();
      if (!uri) continue;
      if (uri.startsWith(toc)) entries.push([annot, Number(uri.slice(toc.length))]);
      else if (!starts.has(uri)) starts.set(uri, [page, annot.lookup(PDFName.of('Rect'), PDFArray).asRectangle()]);
    }
  }
  for (const [annot, i] of entries) {
    const start = starts.get(new URL(postUrl(posts[i])).href);
    annot.delete(PDFName.of('A'));
    if (start) annot.set(PDFName.of('Dest'), all.context.obj([start[0].ref, PDFName.of('XYZ'), null, start[1].y + 60, null]));
  }
  all.setTitle(`r/${sub}`);
  return all.save();
}

(async () => {
  const browser = await chromium.launchPersistentContext(path.join(__dirname, 'reddit-profile'),
    { headless: false, viewport: { width: 1000, height: 900 } });
  try {
    const page = browser.pages()[0] || await browser.newPage();
    const blank = await browser.newPage();
    watch(page);
    await page.bringToFront();
    const store = path.join(__dirname, `${sub}.json`);
    const data = fs.existsSync(store) ? JSON.parse(fs.readFileSync(store, 'utf8')) : { complete: false, posts: {} };
    const keep = () => fs.writeFileSync(store, JSON.stringify(data));

    const flairs = new Set(Object.values(data.posts).map(p => p.flair).filter(Boolean));
    await openFeed(page, 'new/', true);
    const links = new Set(await listPosts(page, data.posts, data.complete && !more, flairs));
    if (more) {
      const extra = async (name, feed) => {
        log(`List: ${name}`);
        try {
          await openFeed(page, feed, false);
          const before = links.size;
          for (const l of await listPosts(page, data.posts, false, flairs)) links.add(l);
          log(`${links.size - before} more posts from this list, ${links.size} in all`);
        } catch (e) {
          log(`Skipped this list: ${e.message}`);
        }
      };
      for (const t of ['all', 'year', 'month']) await extra(`top, ${t}`, `top/?t=${t}`);
      await extra('hot', 'hot/');
      await extra('controversial', 'controversial/?t=all');
      for (const f of flairs) await extra(`flair ${f}`, `new/?f=${encodeURIComponent(`flair_name:"${f}"`)}`);
    }
    const todo = [...links].filter(l => !data.posts[l]);
    log(`${todo.length} posts to read`);
    data.complete = false;
    // Pictures aren't needed until the PDF is made.
    await page.route(/redd\.it|redditmedia\.com/, r => r.abort());
    const queue = [...todo];
    const retried = new Set();
    let pause = 1500; // go easy on Reddit
    for (let refused = 0, done = 0; queue.length;) {
      const l = queue.shift();
      try {
        data.posts[l] = { ...await readPost(page, blank, l), permalink: l };
        refused = 0;
        if (++done % 20 === 0) { keep(); log(`Read ${done} of ${todo.length}`); }
      } catch (e) {
        if (last.status === 404 || retried.has(l) && last.status !== 429) {
          log(`Could not read ${l}: ${e.message.split('\n')[0]}`);
        } else {
          queue.push(l); // try it once more at the end
          retried.add(l);
        }
        if (last.status !== 404) {
          if (refused === 6) { log('Reddit keeps refusing. Run this again in a few hours to continue.'); break; }
          keep();
          await backOff(refused++);
          pause = Math.min(pause * 1.5, 8000);
        }
      }
      await sleep(pause);
    }
    const posts = Object.values(data.posts);
    data.complete = todo.every(l => data.posts[l]);
    keep();
    if (!data.complete) process.exitCode = 1;
    if (!posts.length) throw new Error('No posts could be read');

    posts.sort((a, b) => new Date(a.created) - new Date(b.created));
    const articles = posts.map(article);
    const fill = await getPictures(browser, blank, articles);
    log('Making the PDF...');
    const out = path.join(__dirname, `${sub}.pdf`);
    fs.writeFileSync(out, await makePdf(blank, posts, articles, fill));
    log(`Done: ${posts.length} posts in ${out}${data.complete ? '' : ' (some are missing, run this again to add them)'}`);
  } finally {
    await browser.close();
  }
})().catch(e => { log(`Failed: ${e.message}`); process.exit(1); });
