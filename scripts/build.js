#!/usr/bin/env node
/*
 * build.js — makes the site.
 *   node scripts/build.js                       → site/ for GitHub Pages, with the demo data (fictional)
 *   node scripts/build.js --data FILE --one OUT  → one self-contained HTML file with real data, for a
 *                                                 private preview. Never commit OUT or FILE: real sales
 *                                                 data does not go into this public repository.
 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

const dataFile = arg('--data');
const one = arg('--one');
const data = dataFile ? fs.readFileSync(dataFile, 'utf8') : read('scripts/demo-data.js');

if (one) {
  let html = read('index.html');
  const inline = src => `<script>\n${src}\n</script>`;
  html = html.replace('<link rel="stylesheet" href="./src/styles.css">', `<style>\n${read('src/styles.css')}\n</style>`)
    .replace('<script src="./config.js"></script>', inline('window.BTW_CONFIG = { mode: "trial" };'))
    .replace('<script src="./data.js"></script>', inline(data))
    .replace('<script src="./src/engine.js"></script>', inline(read('src/engine.js')))
    .replace('<script src="./src/state.js"></script>', inline(read('src/state.js')))
    .replace('<script src="./src/i18n.js"></script>', inline(read('src/i18n.js')))
    .replace('<script src="./src/app.js"></script>', inline(read('src/app.js')));
  fs.writeFileSync(one, html);
  console.log('wrote', one, Math.round(html.length / 1024) + ' KB');
} else {
  const out = path.join(root, 'site');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, 'src'), { recursive: true });
  for (const f of ['index.html', 'config.js']) fs.copyFileSync(path.join(root, f), path.join(out, f));
  for (const f of ['engine.js', 'state.js', 'i18n.js', 'app.js', 'styles.css']) fs.copyFileSync(path.join(root, 'src', f), path.join(out, 'src', f));
  fs.writeFileSync(path.join(out, 'data.js'), data);
  console.log('wrote site/');
}
