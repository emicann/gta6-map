#!/usr/bin/env node
// Fetch a subreddit's new posts and rebuild the combined PDF, without asking
// anything, so that it can run on a schedule. Needs save_reddit_post.js and
// combine_posts.js next to it, and one earlier run with --all --login.
//
//   node tools/update_posts.js [subreddit link]
//
// Everything it prints also goes to update.log, next to this script.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const url = process.argv[2] || 'https://www.reddit.com/r/GTA6_playbook/';
const sub = (new URL(url).pathname.match(/^\/r\/([^/]+)/) || [])[1];
if (!sub) { console.error('The link must contain /r/<subreddit>'); process.exit(2); }

const log = text => {
  process.stdout.write(text);
  fs.appendFileSync(path.join(__dirname, 'update.log'), text);
};
const run = (script, ...args) => {
  const r = spawnSync(process.execPath, [path.join(__dirname, script), ...args],
    { cwd: __dirname, encoding: 'utf8', maxBuffer: 1 << 28 });
  log(r.stdout + r.stderr);
  return r.status === 0;
};

log(`\n=== ${new Date().toLocaleString()} ===\n`);
const saved = run('save_reddit_post.js', url, sub, '--all', '--saved-login');
// Even if some posts failed, add the ones that were saved.
const combined = run('combine_posts.js', sub);
log(saved && combined ? 'Update finished\n' : 'Update had problems, see above\n');
process.exitCode = saved && combined ? 0 : 1;
