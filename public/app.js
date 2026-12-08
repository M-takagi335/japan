import { Collection, Shuffle } from './model.js';

const $ = id => document.getElementById(id);
const paths = {
  x:'<path d="m6 6 12 12M18 6 6 18"/>',
  heart:'<path fill="currentColor" d="M20.8 8.7c0 4.6-8.8 9.5-8.8 9.5S3.2 13.3 3.2 8.7a4.6 4.6 0 0 1 8.8-1.9 4.6 4.6 0 0 1 8.8 1.9Z"/>',
  undo:'<path d="M8 5 3 10l5 5M3 10h11a5 5 0 0 1 0 10h-3"/>',
  book:'<path d="M6 4h12v16l-6-4-6 4z"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  moon:'<path d="M20.5 15A8.7 8.7 0 0 1 9 3.5 8.7 8.7 0 1 0 20.5 15Z"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  back:'<path d="m14 6-6 6 6 6"/>',
  trash:'<path d="M4 7h16m-10 4v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'
};
function icon(name) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round">' + paths[name] + '</svg>';
}
for (const [id, name] of Object.entries({skip:'x', like:'heart', undo:'undo', 'bookmark-icon':'book', 'open-details':'info', 'dialog-back':'back', 'dialog-close':'x'})) {
  $(id).innerHTML = icon(name);
}

const card = $('card');
const dialog = $('dialog');
const body = $('dialog-body');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const dark = matchMedia('(prefers-color-scheme: dark)');
const collection = new Collection({
  getItem: key => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value)
});
const archive = 'https://ja.wiktionary.org/';
const licenseUrl = 'https://creativecommons.org/licenses/by-sa/4.0/';
let theme;
try { theme = localStorage.getItem('kotoba.theme'); } catch {}
function paintTheme() {
  const isDark = (theme ?? (dark.matches ? 'dark' : 'light')) === 'dark';
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
  $('theme').innerHTML = icon(isDark ? 'sun' : 'moon');
  $('theme').ariaLabel = isDark ? 'ライトモードに切り替える' : 'ダークモードに切り替える';
}
paintTheme();
dark.addEventListener('change', paintTheme);
$('theme').onclick = () => {
  theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('kotoba.theme', theme); } catch {}
  paintTheme();
};

let index;
let draws;
let current;
let last;
let loading = false;
let failed = false;
let busy = false;
let drag;
let view;
const queue = [];
const files = new Map();
const date = new Intl.DateTimeFormat('ja-JP', { dateStyle:'medium', timeStyle:'short' });

function element(tag, text, cls) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function link(label, url) {
  const node = element('a', label);
  node.href = url;
  node.target = '_blank';
  node.rel = 'noopener noreferrer';
  return node;
}
function urlFor(word) { return archive + 'wiki/' + encodeURIComponent(word.title.replaceAll(' ', '_')); }
function readFor(word) { return word.readings.join(' / '); }

function meanings(parent, word, showGroups) {
  parent.replaceChildren();
  for (const group of word.groups) {
    if (showGroups && group.pos) parent.append(element('h4', group.pos));
    if (group.senses.length === 1) {
      parent.append(element('p', group.senses[0][1]));
      continue;
    }
    const lists = [element('ol')];
    parent.append(lists[0]);
    for (const [depth, text] of group.senses) {
      const level = Math.min(Math.max(depth, 1), lists.length + 1);
      while (lists.length > level) lists.pop();
      if (level > lists.length && lists.at(-1).lastElementChild) {
        const child = element('ol');
        lists.at(-1).lastElementChild.append(child);
        lists.push(child);
      }
      lists.at(-1).append(element('li', text));
    }
  }
}
function refreshCount() {
  try { $('count').textContent = collection.entries().length; }
  catch { $('count').textContent = '–'; }
}
refreshCount();
window.addEventListener('storage', event => {
  if (event.key === collection.key || event.key === null) {
    refreshCount();
    if (dialog.open && view === 'collection') openCollection();
  }
});
function buttons() {
  $('skip').disabled = $('like').disabled = !current || busy;
  $('undo').disabled = !last || busy;
}
function cardContent() {
  card.hidden = !current;
  $('state').hidden = !!current;
  $('state-text').textContent = failed ? '辞書データを読み込めませんでした。' : 'ことばを読み込んでいます…';
  $('retry').hidden = !failed;
  if (current) {
    $('word').textContent = current.title;
    $('word').classList.toggle('long', [...current.title].length > 7);
    $('reading').textContent = readFor(current);
    $('reading').hidden = !current.readings.length;
    const pos = [...new Set(current.groups.map(group => group.pos).filter(Boolean))];
    $('pos').textContent = pos.join('・');
    meanings($('meanings'), current, pos.length > 1);
    $('source').href = urlFor(current);
    $('card-scroll').scrollTop = 0;
  }
  buttons();
}

async function json(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw Error(String(response.status));
  return response.json();
}
function shard(i) {
  if (files.has(i)) return files.get(i);
  const promise = json('/dict/' + index.version + '/' + i + '.json').catch(error => {
    if (files.get(i) === promise) files.delete(i);
    throw error;
  });
  files.set(i, promise);
  if (files.size > 64) files.delete(files.keys().next().value);
  return promise;
}
async function fill() {
  if (loading) return;
  loading = true;
  failed = false;
  $('retry').hidden = true;
  const isFirst = !index;
  try {
    if (!index) {
      const manifest = await json('/dict/index.json');
      if (!Number.isInteger(manifest.total) || manifest.total < 1) throw Error('空の辞書');
      index = manifest;
      draws = new Shuffle(index.total);
    }
    const pending = [];
    if (isFirst && !current && queue.length === 0) {
      queue.push({ ordinal: draws.next() });
      const first = queue[0];
      const page = await shard(Math.floor(first.ordinal / index.size));
      first.word = page[first.ordinal % index.size];
      if (!first.word) throw Error('辞書ファイルの不一致');
      current = queue.shift().word;
      cardContent();
    }
    while (queue.length < Math.min(8, index.total)) queue.push({ ordinal:draws.next() });
    for (const entry of queue) {
      if (entry.word) continue;
      pending.push(shard(Math.floor(entry.ordinal / index.size)).then(page => {
        entry.word = page[entry.ordinal % index.size];
        if (!entry.word) throw Error('辞書ファイルの不一致');
        if (!current && !busy && queue[0]?.word) {
          current = queue.shift().word;
          cardContent();
        }
      }));
    }
    const results = await Promise.allSettled(pending);
    failed = results.some(result => result.status === 'rejected');
  } catch {
    failed = true;
  } finally {
    loading = false;
    if (!current) cardContent();
  }
}
$('retry').onclick = fill;

function motion(x, y, opacity) {
  card.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0) rotate(' + Math.max(-18, Math.min(18, x / 14)) + 'deg)';
  $('verdict').textContent = x > 0 ? '好き' : '興味なし';
  $('verdict').classList.toggle('left', x < 0);
  $('verdict').style.opacity = opacity;
}
function reset(transition = false) {
  card.style.transition = transition && !reduced.matches ? 'transform .29s cubic-bezier(.2,.8,.25,1)' : '';
  motion(0, 0, 0);
}
async function swipe(right) {
  if (!current || busy || dialog.open) return;
  const previous = current;
  let savedAt = null;
  $('notice').textContent = '';
  if (right) {
    try { savedAt = collection.add(previous); }
    catch { $('notice').textContent = '端末に保存できませんでした。空き容量やブラウザー設定を確認してください。'; reset(true); return; }
    refreshCount();
  }
  busy = true;
  buttons();
  const distance = (window.innerWidth + card.offsetWidth) * (right ? 1 : -1);
  card.style.transition = reduced.matches ? '' : 'transform .24s cubic-bezier(.35,.02,.62,1)';
  motion(distance, 45, 1);
  if (!reduced.matches) await new Promise(resolve => setTimeout(resolve, 240));
  last = { word: previous, savedAt };
  current = queue[0]?.word ? queue.shift().word : undefined;
  busy = false;
  reset();
  cardContent();
  if (current && !reduced.matches) {
    card.animate([{ opacity:.45, scale:.975 }, { opacity:1, scale:1 }], { duration:190, easing:'ease-out' });
  }
  if (!failed || current) void fill();
}
function undo() {
  if (!last || busy || dialog.open) return;
  if (last.savedAt) {
    try { collection.remove(last.word.id, last.savedAt); }
    catch { $('notice').textContent = '保存の取り消しができませんでした。'; return; }
  }
  if (current) queue.unshift({ word:current });
  current = last.word;
  last = undefined;
  $('notice').textContent = '';
  refreshCount();
  reset();
  cardContent();
}
$('skip').onclick = () => swipe(false);
$('like').onclick = () => swipe(true);
$('undo').onclick = undo;
window.addEventListener('keydown', event => {
  if (dialog.open || busy || event.repeat || event.altKey || event.metaKey || event.ctrlKey || !current) return;
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  void swipe(event.key === 'ArrowRight');
});
card.addEventListener('pointerdown', event => {
  if (busy || drag || !event.isPrimary || event.button !== 0 || event.target.closest('a, button')) return;
  drag = { id:event.pointerId, x:event.clientX, y:event.clientY, axis:null, dx:0 };
  card.style.transition = '';
});
window.addEventListener('pointermove', event => {
  if (drag?.id !== event.pointerId) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (!drag.axis && Math.max(Math.abs(dx), Math.abs(dy)) >= 9) {
    drag.axis = Math.abs(dx) > Math.abs(dy) * 1.18 ? 'x' : 'y';
    if (drag.axis === 'x') card.setPointerCapture(event.pointerId);
  }
  if (drag.axis !== 'x') return;
  drag.dx = dx;
  motion(dx, dy * .18, Math.min(Math.abs(dx) / 90, 1));
});
function release(event) {
  if (drag?.id !== event.pointerId) return;
  const { dx, axis } = drag;
  drag = undefined;
  if (axis === 'x' && event.type === 'pointerup' && Math.abs(dx) >= Math.min(105, card.offsetWidth * .24)) {
    void swipe(dx > 0);
  } else reset(true);
}
window.addEventListener('pointerup', release);
window.addEventListener('pointercancel', release);

function panel(title, next, back = false) {
  view = next;
  $('dialog-title').textContent = title;
  $('dialog-back').hidden = !back;
  body.replaceChildren();
  dialog.scrollTop = 0;
  if (!dialog.open) dialog.showModal();
}
function sourceInfo(word) {
  const row = element('p');
  row.append(
    link('ウィクショナリー日本語版の該当ページ', urlFor(word)), ' · ',
    link('使用した版', archive + 'w/index.php?oldid=' + word.revision), ' · ',
    link('執筆者・編集履歴', archive + 'w/index.php?action=history&title=' + encodeURIComponent(word.title))
  );
  body.append(row, element('p', '出典：ウィクショナリー日本語版の執筆者。辞書の日本語部分を抽出し、Wiki記法を表示用に変換しています。'));
  body.append(link('CC BY-SA 4.0', licenseUrl));
}
function detail(word, back = false, savedAt) {
  panel('辞書の詳細', 'detail', back);
  body.append(element('h3', word.title));
  if (word.readings.length) body.append(element('p', readFor(word)));
  if (savedAt) body.append(element('p', '保存日時 ' + date.format(new Date(savedAt))));
  const definition = element('div', '', 'meanings');
  meanings(definition, word, true);
  body.append(definition);
  for (const section of word.sections) {
    body.append(element('h4', section.label), element('p', section.lines.join('\n')));
  }
  sourceInfo(word);
}
function openCollection() {
  panel('コレクション', 'collection');
  let entries;
  try { entries = collection.entries(); }
  catch { body.append(element('p', '端末のコレクションを読み込めませんでした。')); return; }
  $('dialog-title').textContent += '　' + entries.length + '件';
  if (!entries.length) body.append(element('p', '好きなことばをここに集めましょう。'));
  for (const { word, savedAt } of entries) {
    const row = element('div', '', 'saved');
    const open = element('button');
    open.type = 'button';
    open.append(element('strong', word.title));
    if (word.readings.length) open.append(element('small', readFor(word)));
    open.append(element('span', word.groups[0].senses[0][1], 'preview'), element('small', date.format(new Date(savedAt))));
    open.onclick = () => detail(word, true, savedAt);
    const remove = element('button', '', 'icon-btn');
    remove.type = 'button';
    remove.ariaLabel = word.title + 'を削除';
    remove.innerHTML = icon('trash');
    remove.onclick = () => {
      try { collection.remove(word.id, savedAt); }
      catch { body.prepend(element('p', '削除できませんでした。')); return; }
      refreshCount();
      openCollection();
    };
    const content = element('div', '', 'saved-content');
    content.append(open, link('元の辞書ページ ↗', urlFor(word)));
    row.append(content, remove);
    body.append(row);
  }
}
$('open-details').onclick = () => current && detail(current);
$('open-collection').onclick = openCollection;
$('dialog-back').onclick = openCollection;
$('open-license').onclick = () => {
  panel('データ出典・ライセンス', 'license');
  body.append(
    element('p', '辞書データの出典はウィクショナリー日本語版の執筆者です。各語の詳細に、該当ページ、使用した版、執筆者を確認できる編集履歴へのリンクを掲載しています。'),
    element('p', '日本語部分の抽出と、Wiki記法の表示用変換を行っています。配布する辞書テキストおよびその加工版には CC BY-SA 4.0 を適用します。個別の帰属や追加条件は各出典ページで確認できます。'),
    element('p', index ? '収録語数　' + index.total.toLocaleString('ja-JP') + '件' : ''),
    link('CC BY-SA 4.0 ライセンス', licenseUrl), element('br'),
    link('ウィクショナリー日本語版', archive), element('br'),
    link('用法ラベルのテンプレートと編集履歴', index?.templateSource ?? archive + 'wiki/Template:context/data'),
    element('br'),
    link('Wikimedia 公開ダンプ', index?.source ?? 'https://dumps.wikimedia.org/jawiktionary/'), element('br'),
    link('Wikimedia 利用規約', 'https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use')
  );
};
void fill();
