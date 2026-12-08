import { createReadStream } from 'node:fs';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { contextLabels, decode, parsePage } from './wiki.mjs';

const [input, source, decompressor = 'bzip2'] = process.argv.slice(2);
if (!input || !source) throw Error('npm run data -- <dump.xml[.bz2]> <公式ダンプURL> [bzip2実行ファイル]');
const root = 'public/dict';
const size = 64;
const stats = {};
const counts = {};
const words = [];
const seen = new Set();
const hash = createHash('sha256');
async function* pages() {
  const child = input.endsWith('.bz2') ? spawn(decompressor, ['-dc', input], { stdio: ['ignore', 'pipe', 'inherit'] }) : null;
  const completed = child ? new Promise(resolve => {
    child.once('error', err => resolve(err));
    child.once('close', code => resolve(code === 0 ? null : Error('bzip2: ' + code)));
  }) : Promise.resolve(null);
  const stream = child?.stdout ?? createReadStream(input);
  stream.setEncoding('utf8');
  let buffer = '';
  let finished = false;
  try {
    for await (const chunk of stream) {
      buffer += chunk;
      let end;
      let processed = 0;
      while ((end = buffer.indexOf('</page>', processed)) !== -1) {
        const start = buffer.indexOf('<page>', processed);
        if (start === -1 || start > end) throw Error('XML page boundary');
        yield buffer.slice(start, end);
        processed = end + 7;
      }
      buffer = buffer.slice(processed);
    }
    finished = true;
    const error = await completed;
    if (error) throw error;
    if (!buffer.includes('</mediawiki>')) throw Error('ダンプのXMLが途中で終了しました');
  } finally {
    if (!finished) child?.kill();
    await completed;
  }
}

const textOf = page => page.match(/<text\b[^>]*>([^]*?)<\/text>/)?.[1];
const revisionOf = page => Number(page.match(/<revision>\s*<id>(\d+)<\/id>/)?.[1]);
const templateSource = 'https://ja.wiktionary.org/wiki/Template:context/data';
let labels;
let labelRevision;
for await (const page of pages()) {
  if (!/<title>(?:テンプレート|Template):context\/data<\/title>/.test(page)) continue;
  labels = contextLabels(decode(textOf(page) || ''));
  labelRevision = revisionOf(page);
  break;
}
if (!labels?.size || !labelRevision) throw Error('用法ラベルのテンプレートを解析できません');

const count = label => { stats[label] = (stats[label] ?? 0) + 1; };
for await (const page of pages()) {
  count('全ページ');
  if (!/<ns>0<\/ns>/.test(page)) { count('標準名前空間外'); continue; }
  if (/<redirect\b/.test(page)) { count('リダイレクト'); continue; }
  const fields = page.match(/<title>([^]*?)<\/title>\s*<ns>0<\/ns>\s*<id>(\d+)<\/id>/);
  const revision = revisionOf(page);
  const text = textOf(page);
  if (!fields || !revision || !text) { count('本文・IDなし'); continue; }
  const title = decode(fields[1]);
  if (seen.has(title)) { count('重複見出し'); continue; }
  const wiki = decode(text);
  const { word, reason } = parsePage({ id: Number(fields[2]), title, revision, wiki }, labels);
  if (!word) { count(reason); continue; }
  seen.add(title);
  words.push(word);
  for (const pos of new Set(word.groups.map(group => group.pos || '品詞見出しなし'))) counts[pos] = (counts[pos] ?? 0) + 1;
}
if (!words.length) throw Error('辞書データが空です');
const files = [];
for (let i = 0; i < words.length; i += size) {
  const json = JSON.stringify(words.slice(i, i + size));
  hash.update(json);
  files.push(json);
}
const version = hash.digest('hex').slice(0, 16);
await mkdir(root + '/' + version, { recursive: true });
for (let i = 0; i < files.length; i++) await writeFile(root + '/' + version + '/' + i + '.json', files[i]);
const manifest = { version, total: words.length, size, source, stats, counts, templateSource, labelRevision, license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/' };
await writeFile(root + '/index.tmp', JSON.stringify(manifest, null, 2) + '\n');
await rename(root + '/index.tmp', root + '/index.json');
console.log(JSON.stringify(manifest, null, 2));
