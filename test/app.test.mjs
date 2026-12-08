import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Shuffle, Collection } from '../public/model.js';
import { contextLabels, parsePage } from '../scripts/wiki.mjs';

test('日本語の語義だけを抽出し、複数の語義と原文を保持する', () => {
  const wiki = [
    '=={{L|ja}}==', '==={{noun}}===', "'''[[東]] [[雲]]'''",
    '#（トウウン）東の空の雲。', "#（'''[[しののめ]]'''）[[あけがた|明け方]]。",
    '==={{etym}}===', '* 語源の原文', '=={{L|zh}}==', '===名詞===', '#外国語の項目'
  ].join('\n');
  const { word } = parsePage({ id:1, title:'東雲', revision:2, wiki });
  assert.deepEqual(word.readings, ['トウウン', 'しののめ']);
  assert.deepEqual(word.groups, [{ pos:'名詞', senses:[[1,'（トウウン）東の空の雲。'],[1,'（しののめ）明け方。']] }]);
  assert.deepEqual(word.sections, [{ label:'語源', lines:['語源の原文'] }]);
  assert.equal(parsePage({ wiki:'=={{en}}==\n===名詞===\n#英語' }).word, undefined);
  assert.equal(parsePage({ wiki:'=={{ja}}==\n===名詞===\n#一つ。\n#{{未対応|語義}}' }).word, undefined);
});

test('用法ラベルとルビは辞書の記法を展開し、脚注は出典に残す', () => {
  const labels = contextLabels('-->|archaic={{#switch:{{{2}}}|label=古語・廃語|category=古語・廃語}}<!--');
  const wiki = '=={{ja}}==\n==={{noun}}・{{adverb}}===\n#{{タグ|ja|archaic}}{{ruby|手|[[て]]}}を[[みる|見る]]。<ref>出典本文</ref>';
  const { word } = parsePage({ id:1, title:'例', revision:2, wiki }, labels);
  assert.deepEqual(word.groups, [{ pos:'名詞・副詞', senses:[[1,'(古語・廃語) 手（て）を見る。']] }]);
  assert.deepEqual(word.sections, [{ label:'出典', lines:['出典本文'] }]);
});

test('一巡中は重複がなく、次の周回との境界でも連続しない', () => {
  const shuffle = new Shuffle(10000);
  const first = Array.from({ length:10000 }, () => shuffle.next());
  const second = Array.from({ length:10000 }, () => shuffle.next());
  for (const pass of [first, second]) {
    assert.equal(new Set(pass).size, 10000);
    assert.ok(pass.every(value => value >= 0 && value < 10000));
  }
  assert.notEqual(first.at(-1), second[0]);
});

test('各ランダム選択経路から同じ確率で全順列を生成する', () => {
  const permutations = new Set();
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 2; j++) {
      const choices = [i, j, 0];
      const shuffle = new Shuffle(3, () => choices.shift());
      permutations.add([shuffle.next(), shuffle.next(), shuffle.next()].join(''));
    }
  }
  assert.equal(permutations.size, 6);
});

test('端末内コレクションは保存時の内容を保ち、後から保存した順で表示する', () => {
  const data = new Map();
  const storage = { setItem:(key, value) => data.set(key, value), getItem:key => data.get(key) };
  const collection = new Collection(storage);
  const savedAt = collection.add({ id:4, title:'月' });
  collection.add({ id:8, title:'夕立' });
  assert.equal(collection.add({ id:19, title:'月' }), null);
  assert.deepEqual(new Collection(storage).entries().map(item => item.word.title), ['夕立','月']);
  collection.remove(4, 'another-operation');
  assert.equal(collection.entries().length, 2);
  collection.remove(4, savedAt);
  assert.deepEqual(new Collection(storage).entries().map(item => item.word.id), [8]);
});

test('配布する全ファイルの件数、識別子、語義と参照版を検証する', () => {
  const root = new URL('../public/dict/', import.meta.url);
  const read = path => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
  const index = read('index.json');
  const titles = new Set();
  const ids = new Set();
  let shinonome;
  for (let offset = 0; offset < index.total; offset += index.size) {
    const words = read(index.version + '/' + Math.floor(offset / index.size) + '.json');
    assert.equal(words.length, Math.min(index.size, index.total - offset));
    for (const word of words) {
      assert.ok(word.title && Number.isSafeInteger(word.revision) && Number.isSafeInteger(word.id));
      assert.ok(word.groups.length && word.groups.every(group => group.senses.length && group.senses.every(([depth, text]) => depth && text)));
      titles.add(word.title);
      ids.add(word.id);
      if (word.title === '東雲') shinonome = word;
    }
  }
  assert.equal(titles.size, index.total);
  assert.equal(ids.size, index.total);
  assert.ok(index.total > 50000);
  assert.equal(shinonome.groups[0].senses[1][1], '（しののめ）明け方。');
});
