#!/usr/bin/env node
// Combine the posts saved by save_reddit_post.js --all into one PDF, oldest first.
//
//   npm i pdf-lib   (first time)
//   node tools/combine_posts.js <folder>
//
// Writes <folder>.pdf next to the folder. A post that has only a PNG is added
// as one long page.
const fs = require('fs');
const path = require('path');
const { PDFDocument } = require('pdf-lib');

const dir = process.argv[2];
if (!dir || !fs.existsSync(dir)) {
  console.error(dir ? `No such folder: ${dir}` : 'Usage: node combine_posts.js <folder>');
  process.exit(2);
}

(async () => {
  // Files are named <post id>-<title>. Ids are base-36 numbers that grow over time.
  const id = name => parseInt(name.split('-')[0], 36);
  const names = [...new Set(fs.readdirSync(dir).filter(f => /\.(pdf|png)$/.test(f)).map(f => f.slice(0, -4)))]
    .sort((a, b) => id(a) - id(b));
  if (!names.length) throw new Error(`No saved posts in ${dir}`);

  const all = await PDFDocument.create();
  const failed = [];
  for (const name of names) {
    const file = path.join(dir, name);
    try {
      if (fs.existsSync(`${file}.pdf`)) {
        const post = await PDFDocument.load(fs.readFileSync(`${file}.pdf`));
        for (const page of await all.copyPages(post, post.getPageIndices())) all.addPage(page);
      } else {
        const png = await all.embedPng(fs.readFileSync(`${file}.png`));
        const size = [595, png.height * 595 / png.width]; // A4 width
        all.addPage(size).drawImage(png, { x: 0, y: 0, width: size[0], height: size[1] });
      }
    } catch (e) {
      failed.push(`${name}: ${e.message}`);
    }
  }
  const out = `${path.resolve(dir)}.pdf`;
  fs.writeFileSync(out, await all.save());
  console.log(`Saved ${out}: ${names.length - failed.length} posts, ${all.getPageCount()} pages`);
  if (failed.length) {
    console.log(`Could not add:\n${failed.join('\n')}`);
    process.exitCode = 1;
  }
})().catch(e => { console.error(e.message); process.exit(1); });
