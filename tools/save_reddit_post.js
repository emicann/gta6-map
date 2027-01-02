#!/usr/bin/env node
// Save a Reddit post (no comments, no sidebar) as PNG and PDF.
//
//   npm i --no-save playwright && npx playwright install chromium   (first time)
//   node tools/save_reddit_post.js <post or share url> [output name] [--headed]
//
// Writes <output name>.png and <output name>.pdf (default: reddit-post).
// --headed opens a visible browser: use it if Reddit asks for a check or login.
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const headed = args.includes('--headed');
const [url, out = 'reddit-post'] = args.filter(a => !a.startsWith('--'));
if (!url) {
  console.error('Usage: node save_reddit_post.js <url> [output name] [--headed]');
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

(async () => {
  const browser = await chromium.launch({ headless: !headed });
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 1200 }, deviceScaleFactor: 2 });
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const post = page.locator('shreddit-post').first();
    try {
      // With --headed, leave time to pass a check or log in by hand.
      await post.waitFor({ state: 'visible', timeout: headed ? 180000 : 30000 });
    } catch {
      const text = (await page.locator('body').innerText().catch(() => '')).trim().slice(0, 300);
      throw new Error(`No post found at ${page.url()}\nPage says: ${text || '(nothing)'}\n` +
        (headed ? '' : 'Reddit may be blocking the headless browser: try again with --headed.'));
    }
    await page.waitForLoadState('load', { timeout: 20000 }).catch(() => {});

    const failed = await post.evaluate(isolate);
    for (const src of failed) console.warn('Image did not load:', src);

    await post.screenshot({ path: `${out}.png` });
    await page.emulateMedia({ media: 'screen' });
    // page.pdf() is supported in headless Chromium; older versions refuse it when headed.
    let pdf = true;
    await page.pdf({
      path: `${out}.pdf`, format: 'A4', printBackground: true,
      margin: { top: '12mm', bottom: '12mm', left: '10mm', right: '10mm' },
    }).catch(e => { pdf = false; console.warn('PDF not saved:', e.message.split('\n')[0]); });
    console.log(`Saved ${out}.png${pdf ? ` and ${out}.pdf` : ''} from ${page.url().split('?')[0]}`);
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e.message); process.exit(1); });
