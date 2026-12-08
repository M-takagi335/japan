const entities = { amp:'&', lt:'<', gt:'>', quot:'"', apos:"'", nbsp:'\u00a0', ndash:'–', mdash:'—', hellip:'…', middot:'·', minus:'−' };
export function decode(value) {
  return value.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (raw, key) => {
    if (key[0] !== '#') return entities[key] ?? raw;
    const code = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : raw;
  });
}

const posPattern = /^(?:名詞|代名詞|固有名詞|動詞|助動詞|形容詞|形容動詞|副詞|連体詞|接続詞|感動詞|間投詞|助詞|接頭辞|接尾辞|接辞|成句|慣用句|ことわざ|諺|四字熟語|熟語|擬音語|擬態語|連語|略語|記号|数詞|冠詞|連結形|語句|フレーズ|句|表現|語幹|語素|句動詞|漢字|和製漢語|和語|形容名詞)(?:[（(][^）)]*[）)]|[ 　]*[0-9０-９]+)?$/;
const semanticHeading = /^(?:語義|意味|定義|意義|字義)(?:[ 　]*[0-9０-９]+)?$/;
const ancillary = /^(?:語源|由来|用例|例文|使用例|類義語|同義語|対義語|関連語|派生語|下位語|上位語|発音|読み(?:方)?|別表記|異表記|異綴|成句|慣用句|語法|用法|注記|備考|出典|参考|脚注|参照|活用|表記|複合語|同音異義語)/;
const japaneseHeading = /^(?:日本語(?:\s*\([^)]*\))?|\{\{\s*(?:ja|-ja-|L\s*\|\s*ja|language\s*\|\s*ja)\s*\}\})$/i;

export function contextLabels(source) {
  const labels = new Map();
  for (const line of source.split('\n')) {
    const matched = line.match(/^-->\|([^=]+)=\{\{#switch:\{\{\{2\}\}\}\|label=(.*?)\|category=/);
    if (!matched || matched[1] === '#default') continue;
    for (const key of matched[1].split('|')) if (!labels.has(key)) labels.set(key, matched[2]);
  }
  return labels;
}

function template(body, title, labels) {
  const fields = body.match(/\[\[[^\[\]]*\]\]|[^|\[]+|\[|\|/g) ?? [];
  const args = [''];
  for (const field of fields) {
    if (field === '|') args.push('');
    else args[args.length - 1] += field;
  }
  const name = args.shift().trim().toLowerCase();
  const named = new Map();
  const positional = [];
  for (const field of args.map(x => x.trim())) {
    const arg = field.match(/^([\w-]+)=(.*)$/s);
    if (arg) named.set(arg[1], arg[2]);
    else positional.push(field);
  }
  const qualifier = values => '(' + values.join(', ') + ')';
  const [a, b, c, d, e, f] = positional;
  const ruby = (base, reading) => base + '（' + reading + '）';
  const topic = (key, i, keys) => {
    const part = labels.get(key) ?? key;
    const next = keys[i + 1];
    if (key === '_') return ' ';
    if (key === ',') return ', ';
    if (key === 'and') return '及び';
    if (key === 'or') return '又は';
    return part + (next && ![',', 'or', 'and', '_'].includes(next) ? ', ' : '');
  };
  switch (name) {
    case 'pagename': return title;
    case 'ruby': return a && b ? ruby(a, b) : null;
    case 'ふりがな': {
      const reading = [named.get('yomi1') || b, ...[2,3,4,5].map(n => named.get('yomi' + n))].filter(Boolean);
      return a && reading.length ? ruby(named.get('l1') || a, reading.join('、')) : null;
    }
    case 'おくりがな': return a && b && c?.endsWith(b) && c.length > b.length ? ruby(a, c.slice(0, -b.length)) + b : null;
    case 'おくりがな2': return a && b && c ? ruby(a, b) + c : null;
    case 'おくりがな3': return d && e && f !== undefined ? (a && b ? ruby(a, b) : '') + (c || '') + ruby(d, e) + f : null;
    case 'l': case 'm': case 'link': case 'mention': return c || b || null;
    case 'w': return b || a || null;
    case 'wp': return a ? '(wp)' : null;
    case 'wikipedia-s': return a ? (named.get('label') || b || a) + ' (wp)' : null;
    case 'lang': return b || null;
    case 'context': return named.get('lang') && a ? '(' + positional.filter(Boolean).map(topic).join('') + ') ' : null;
    case 'topcat': return '';
    case 'タグ': {
      const label = named.get('label');
      if (label === 'no') return '';
      if (label) return qualifier([label]);
      return a !== undefined && b ? '(' + positional.slice(1).filter(Boolean).map(topic).join('') + ') ' : null;
    }
    case 'ラベル': {
      const label = named.get('label');
      if (label === 'no') return '';
      if (label) return qualifier([label]);
      const values = Array.from({length:9}, (_, i) => named.get('label' + (i + 1)) ?? named.get(i ? 'cat' + (i + 1) : 'cat') ?? positional[i + 1]).filter(Boolean);
      return values.length ? qualifier(values) + ' ' : null;
    }
    case 'q': case 'qualifier': return a ? qualifier(positional.filter(Boolean)) : null;
    case 'defdate': return a ? '[' + a + ']' : null;
    case '学名': case '学名は': {
      const scientific = a === 's' ? (c || b) : a;
      return scientific ? (name === '学名は' ? '学名は ' : '') + scientific : null;
    }
    case 'wagokanji of': return a ? a + 'の漢字表記。' : null;
    case 'kyujitai of': return a ? a + 'の旧字体表記。' : null;
    default: return null;
  }
}

export function renderWiki(source, title, preserve = false, labels = new Map()) {
  let unresolved = false;
  const rendered = source
    .replace(/<!--[^]*?-->/g, '')
    .replace(/\[\[\s*(?:カテゴリ|category):[^\[\]]*\]\]/gi, '')
    .replace(/\{\{([^{}]*)\}\}/g, (raw, body) => {
      const value = template(body, title, labels);
      if (value !== null) return value;
      unresolved = true;
      return raw;
    })
    .replace(/\[\[([^\[\]]+)\]\]/g, (raw, target) => {
      if (/^(?:ファイル|画像|file|image|カテゴリ|category):/i.test(target)) return '';
      const parts = target.split('|');
      if (parts.length === 1) return parts[0].replace(/^:/, '').replace(/#.+$/, '');
      if (parts.at(-1)) return parts.at(-1);
      unresolved = true;
      return raw;
    })
    .replace(/\[(https?:\/\/[^\s\]]+)(?:[ \t]+([^\]]+))?\]/g, (_, url, label) => label ? label + '（' + url + '）' : url)
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<ref\b[^>]*\/>/gi, '')
    .replace(/<ref\b[^>]*>([^]*?)<\/ref\s*>/gi, '〔$1〕')
    .replace(/<\/?[a-z][^<>]*>/gi, '')
    .replace(/'{2,5}/g, '');
  if (!preserve && (unresolved || /\{\{|\}\}|\[\[|\]\]|&[a-z]+;/i.test(rendered))) return null;
  return decode(rendered).trim();
}

const headingTemplates = {
  noun:'名詞', 'proper noun':'固有名詞', 'proper-noun':'固有名詞', verb:'動詞', adj:'形容詞',
  adjective:'形容詞', adv:'副詞', adverb:'副詞', pron:'発音', pronoun:'代名詞',
  conj:'接続詞', intj:'感動詞', interj:'間投詞', particle:'助詞', prefix:'接頭辞',
  suffix:'接尾辞', affix:'接辞', phrase:'成句', proverb:'ことわざ', idiom:'慣用句',
  num:'数詞', numeral:'数詞', symbol:'記号', auxiliary:'助動詞', 'adj-na':'形容動詞',
  synonym:'類義語', antonym:'対義語', etym:'語源', drv:'派生語', rel:'関連語', trans:'翻訳',
  'adj-i':'形容詞', 'aux-verb':'助動詞', 'adnominal':'連体詞', 'conjunction':'接続詞',
  interjection:'感動詞', 'alternative forms':'別表記', usage:'用法',
  prov:'ことわざ', name:'固有名詞', adjectivenoun:'形容動詞', abbr:'略語',
  wago:'和語の漢字表記', wagokanji:'和語の漢字表記', kangokana:'漢語のかな表記',
  related:'関連語', conjug:'活用', alter:'別表記', colloc:'連語', comp:'複合語',
  desc:'派生語', seealso:'参照', homonym:'同音異義語'
};
function sectionHeading(raw) {
  const heading = raw.trim();
  const labelled = heading.match(/^\{\{(?:jachar|pos|品詞)\|([^{}|]+)(?:\|ja)?\}\}$/i);
  return labelled?.[1] ?? heading.replace(/\{\{\s*([\w -]+)\s*(?:\|ja)?\}\}/gi, (raw, name) =>
    Object.hasOwn(headingTemplates, name.trim().toLowerCase()) ? headingTemplates[name.trim().toLowerCase()] : raw);
}

function posHeading(label) {
  const base = label.split(/[:：]/, 1)[0].trim();
  return base.split('・').every(part => posPattern.test(part.trim()));
}

export function parsePage({ id, title, revision, wiki }, labels = new Map()) {
  const language = [];
  let inside = false;
  for (const line of wiki.replace(/<!--[^]*?-->/g, '').split(/\r?\n/)) {
    const top = line.match(/^==(?!=)\s*(.*?)\s*==[ \t]*$/);
    const legacy = line.trim().match(/^\{\{(-[a-z]{2,3}-)\}\}$/i);
    if (top || legacy) {
      inside = japaneseHeading.test(top?.[1] ?? line.trim());
      if (inside) language.push('===日本語===');
      continue;
    }
    if (inside) language.push(line);
  }
  if (!language.length) return { reason: '非日本語または日本語見出しなし' };

  const groups = [];
  const sections = [];
  const readings = new Set();
  const kana = /^[ぁ-ゖァ-ヺー・\s]+$/u;
  let context = [];
  let section;
  let group;
  let unsupported = false;

  for (const line of language) {
    const h = line.match(/^(={3,6})(?!=)\s*(.*?)\s*\1[ \t]*$/);
    if (h) {
      const label = sectionHeading(h[2]);
      context = context.filter(item => item.level < h[1].length);
      context.push({ level: h[1].length, label });
      section = undefined;
      group = undefined;
      continue;
    }
    const label = context.at(-1)?.label || '';
    const pos = context.findLast(item => posHeading(item.label))?.label || '';
    const excludedContext = context.some(item => /^(?:翻訳|他言語|外国語|中国語|朝鮮語|英語|漢字の用法)/.test(item.label));
    if (excludedContext) continue;
    const listEntry = /^(?:和語の漢字表記|漢語のかな表記|同音異義語)$/.test(label) &&
      line.match(/^\*\s*(【.+?】\s*[^\s。].+)$/);
    const sense = line.match(/^(#+)[ \t]*([^#*:; \t].*)$/) || (listEntry && ['', '#', listEntry[1]]);
    if (sense && (listEntry || posHeading(label) || semanticHeading.test(label) || /^語源(?:[ 　]*\d+)?$|^日本語$/.test(label))) {
      const citations = [];
      const prose = sense[2].replace(/<ref\s+[^>]*\/>/gi, '').replace(/<ref\b[^>]*>([^]*?)<\/ref\s*>/gi, (_, cite) => {
        citations.push(renderWiki(cite, title, true, labels));
        return '';
      });
      const text = renderWiki(prose, title, false, labels);
      if (!text) {
        unsupported = true;
        continue;
      }
      if (!group) {
        group = { pos, senses: [] };
        groups.push(group);
      }
      group.senses.push([sense[1].length, text]);
      if (citations.length) sections.push({ label:'出典', lines:citations });
      const inline = text.match(/^[（(]([^）)]+)[）)]/);
      if (inline && kana.test(inline[1]) && (/^[ァ-ヺー]+$/.test(inline[1]) || sense[2].match(/^[（(](?:'{2,5})?\[\[/))) readings.add(inline[1]);
      continue;
    }
    const pronunciation = line.match(/^\s*\{\{ja-pron\|([^{}|]+)(?:\|[^{}]*)?\}\}\s*$/i);
    if (pronunciation && kana.test(pronunciation[1])) readings.add(pronunciation[1]);
    const headword = line.match(/^\s*\{\{ja-(?:noun(?:-suru)?|verb|adj(?:-na|-i)?|adv)\|([^{}]+)\}\}\s*$/i);
    if (headword) {
      for (const parameter of headword[1].split('|')) {
        if (parameter.includes('=')) continue;
        const value = renderWiki(parameter, title);
        if (value && kana.test(value)) readings.add(value);
      }
    }
    const ruby = line.match(/^\s*(?:'{2,5})?\{\{(?:ruby|ルビ|ふりがな)\|[^|{}]+\|([^|{}]+)\}\}(?:'{2,5})?\s*$/i);
    if (ruby && kana.test(ruby[1])) readings.add(ruby[1]);
    const reading = line.match(/^\s*(?:'''[^']+'''|\{\{PAGENAME\}\})\s*[（(]\s*(.+?)[）)]\s*$/i);
    if (reading) {
      const value = renderWiki(reading[1], title);
      if (value && value.split(/[、,／/]/).every(x => kana.test(x))) readings.add(value);
    }
    const example = line.match(/^#+[:*]+\s*(.+)$/);
    const attribution = /^\s*\{\{[^{}]*(?:attribution|帰属|出典|転載)[^{}]*\}\}/i.test(line);
    const labelForDetail = example ? '用例' : attribution ? '出典・帰属' : ancillary.test(label) && !posHeading(label) ? label : '';
    if (labelForDetail && line.trim()) {
      const text = renderWiki((example?.[1] ?? line).replace(/^[:*]+\s*/, ''), title, true, labels);
      if (text) {
        if (section?.label !== labelForDetail) {
          section = { label: labelForDetail, lines: [] };
          sections.push(section);
        }
        section.lines.push(text);
        if (/^読み(?:方)?$/.test(labelForDetail) && kana.test(text)) readings.add(text);
      }
    }
  }
  if (unsupported) return { reason: '未対応の語義記法' };
  if (!groups.length) return { reason: '対応形式の日本語語義なし' };
  return { word: { id, title, revision, readings: [...readings], groups, sections } };
}
