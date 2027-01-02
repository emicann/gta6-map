#!/usr/bin/env node
// Save a Reddit post (no comments, no sidebar) as PNG and PDF.
//
//   npm i --no-save playwright && npx playwright install chromium   (first time)
//   node tools/save_reddit_post.js <post or share url> [output name] [--headed]
//
//   node tools/save_reddit_post.js <any link in a subreddit> [folder] --all [--headed]
//
// Writes <output name>.png and <output name>.pdf (default: reddit-post).
// --all saves every post the subreddit lists (Reddit lists about 1000 at most),
// newest first, into a folder named after it. Run it again to resume: posts
// already saved are skipped.
// --headed opens a visible browser: use it if Reddit asks for a check.
// --login also opens Reddit's login page first and waits for you to log in. The
// login is kept in the folder reddit-profile next to this script, so treat that
// folder like a password; delete it to log out. --saved-login uses that login
// again without asking.
const fs = require('fs');
const path = require('path');
const readline = require('readline/promises');
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const login = args.includes('--login');
const profile = login || args.includes('--saved-login');
const headed = profile || args.includes('--headed');
const all = args.includes('--all');
const [url, name] = args.filter(a => !a.startsWith('--'));
if (!url) {
  console.error('Usage: node save_reddit_post.js <url> [output name] [--all] [--login | --saved-login] [--headed]');
  process.exit(2);
}

// Runs in the page: hide everything that isn't the post or one of its ancestors.
async function isolate(post) {
  const style = document.createElement('style');
  style.textContent = '.srp-hide{display:none!important}' +
    'html,body{overflow:visible!important;height:auto!important}' +
    '.srp-gallery img{display:block;max-width:100%;height:auto;margin:12px auto}';
  document.head.append(style);

  for (let el = post; el.parentElement && el !== document.body; el = el.parentElement) {
    for (const sib of el.parentElement.children) {
      if (sib !== el && !['STYLE', 'LINK', 'SCRIPT'].includes(sib.tagName)) sib.classList.add('srp-hide');
    }
  }

  // A gallery shows one slide at a time: replace it with all its images, stacked.
  for (const gallery of post.querySelectorAll('gallery-carousel')) {
    const box = document.createElement('div');
    box.className = 'srp-gallery';
    const seen = new Set();
    for (const img of gallery.querySelectorAll('li img')) {
      const src = img.getAttribute('src') || img.dataset.lazySrc;
      if (!src || seen.has(src)) continue;
      seen.add(src);
      const copy = new Image();
      copy.src = src;
      box.append(copy);
    }
    if (seen.size) gallery.replaceWith(box);
  }

  // Load lazy images, waiting at most 15 s for each.
  const failed = [];
  await Promise.all([...post.querySelectorAll('img')].map(async img => {
    if (!img.getAttribute('src') && img.dataset.lazySrc) img.src = img.dataset.lazySrc;
    img.loading = 'eager';
    await Promise.race([img.decode().catch(() => {}), new Promise(r => setTimeout(r, 15000))]);
    if (img.getAttribute('src') && !img.naturalWidth) failed.push(img.src);
  }));
  await document.fonts.ready;
  window.scrollTo(0, 0);
  return failed;
}

// Open a page and wait for a post to show up on it.
async function open(page, target, wait) {
  await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const post = page.locator('shreddit-post').first();
  try {
    await post.waitFor({ state: 'visible', timeout: wait });
  } catch {
    const text = (await page.locator('body').innerText().catch(() => '')).trim().slice(0, 300);
    throw new Error(`No post found at ${page.url()}\nPage says: ${text || '(nothing)'}\n` +
      (headed ? '' : 'Reddit may be blocking the headless browser: try again with --headed.'));
  }
  await page.waitForLoadState('load', { timeout: 20000 }).catch(() => {});
  return post;
}

async function savePost(page, target, out, wait) {
  const post = await open(page, target, wait);
  const failed = await post.evaluate(isolate);
  for (const src of failed) console.warn('Image did not load:', src);
  // Older Chromium versions refuse to make a PDF when headed.
  let pdf = true;
  await page.pdf({
    path: `${out}.pdf`, format: 'A4', printBackground: true,
    margin: { top: '12mm', bottom: '12mm', left: '10mm', right: '10mm' },
  }).catch(e => { pdf = false; console.warn('PDF not saved:', e.message.split('\n')[0]); });
  // The PNG goes last: --all takes it to mean that the post is done.
  await post.screenshot({ path: `${out}.png` });
  console.log(`Saved ${out}.png${pdf ? ` and ${out}.pdf` : ''}`);
}

// Scroll the subreddit's "new" feed to its end and return the posts' paths.
async function listPosts(page, feed, sub, wait) {
  await open(page, feed, wait);
  const found = new Set();
  for (let idle = 0; idle < 10;) {
    const before = found.size;
    const links = await page.locator('shreddit-post').evaluateAll(
      posts => posts.map(p => p.getAttribute('permalink')));
    for (const link of links) {
      if (link && link.toLowerCase().startsWith(`/r/${sub.toLowerCase()}/comments/`)) found.add(link);
    }
    if (found.size > before) { idle = 0; console.log(`Found ${found.size} posts...`); } else idle++;
    await page.evaluate(() => { window.scrollBy(0, -300); window.scrollTo(0, document.body.scrollHeight); });
    await page.waitForTimeout(1500);
  }
  return [...found];
}

async function saveAll(page, wait) {
  const { origin, pathname } = new URL(url);
  const sub = (pathname.match(/^\/r\/([^/]+)/) || [])[1];
  if (!sub) throw new Error('--all needs a link that contains /r/<subreddit>');
  const dir = name || sub;
  const posts = await listPosts(page, `${origin}/r/${sub}/new/`, sub, wait);
  if (!posts.length) throw new Error(`No posts found in r/${sub}`);
  fs.mkdirSync(dir, { recursive: true });
  const missed = [];
  for (const [i, link] of posts.entries()) {
    const [, , , id, slug = ''] = link.split('/').filter(Boolean);
    const file = `${id}-${decodeURIComponent(slug)}`.replace(/[^\p{L}\p{N}_-]/gu, '_').slice(0, 80);
    const out = path.join(dir, file);
    if (fs.existsSync(`${out}.png`)) continue;
    console.log(`[${i + 1}/${posts.length}]`);
    try {
      await savePost(page, origin + link, out, headed ? 60000 : 30000);
    } catch (e) {
      missed.push(origin + link);
      console.warn(`Skipped ${link}: ${e.message}`);
    }
    await page.waitForTimeout(2000); // go easy on Reddit
  }
  console.log(`Done: ${posts.length - missed.length} of ${posts.length} posts are in the folder ${dir}`);
  if (missed.length) {
    console.log(`Not saved (run the same command again to retry):\n${missed.join('\n')}`);
    process.exitCode = 1;
  }
}

(async () => {
  const view = { viewport: { width: 1000, height: 1200 }, deviceScaleFactor: 2 };
  const browser = profile
    ? await chromium.launchPersistentContext(path.join(__dirname, 'reddit-profile'), { headless: false, ...view })
    : await chromium.launch({ headless: !headed });
  try {
    const page = profile ? browser.pages()[0] || await browser.newPage() : await browser.newPage(view);
    if (login) {
      await page.goto(`${new URL(url).origin}/login/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      await rl.question('Log in to Reddit in the browser window, then come back here and press Enter. ');
      rl.close();
    }
    await page.emulateMedia({ media: 'screen' });
    // With --headed, leave time to pass a check or log in by hand.
    const wait = headed ? 180000 : 30000;
    if (all) await saveAll(page, wait);
    else await savePost(page, url, name || 'reddit-post', wait);
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e.message); process.exit(1); });
