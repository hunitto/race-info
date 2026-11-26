// 러닝위키 대회 일정 페이지를 읽어서 races.json 만들기 (GitHub Actions에서 하루 1번 실행)
'use strict';
const fs = require('fs');

const UA = 'Mozilla/5.0 (race-info collector)';

// HTML 태그 제거 + 특수문자 변환
function text(s) {
  return String(s || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ').trim();
}

function cell(row, n) {
  const m = row.match(new RegExp(`<td class="column-${n}">([\\s\\S]*?)</td>`));
  return m ? m[1] : '';
}

function parse(html, year) {
  const races = [];
  const rows = html.match(/<tr class="row-\d+">[\s\S]*?<\/tr>/g) || [];
  for (const row of rows) {
    const d = text(cell(row, 1)).match(/(\d{1,2})월\s*(\d{1,2})일/);
    if (!d) continue;
    const c2 = cell(row, 2);
    const a = c2.match(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    const name = text(a ? a[2] : c2.replace(/<span class="race-courses">[\s\S]*?<\/span>/, ''));
    if (!name) continue;
    const cm = c2.match(/<span class="race-courses">([\s\S]*?)<\/span>/);
    const courses = cm ? text(cm[1]) : '';
    const c4 = cell(row, 4);
    const ds = c4.match(/data-start="([^"]*)"/);
    const dd = c4.match(/data-deadline="([^"]*)"/);
    races.push({
      date: `${year}-${d[1].padStart(2, '0')}-${d[2].padStart(2, '0')}`,
      name,
      courses,
      region: text(cell(row, 3)),
      type: /트레일|trail|산악|스카이|클라임|climb/i.test(name + ' ' + courses) ? 'trail' : 'road',
      regStart: ds ? ds[1] : '',
      regEnd: dd ? dd[1] : '',
      link: a ? a[1] : '',
    });
  }
  return races;
}

(async () => {
  const y = new Date().getFullYear();
  const all = [];
  for (const year of [y, y + 1]) {
    const url = `https://runningwikii.com/entry/${year}-marathon-running-schedule/`;
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) { console.log(`${year}: 페이지 없음 (${res.status})`); continue; }
      const list = parse(await res.text(), year);
      console.log(`${year}: ${list.length}건`);
      all.push(...list);
    } catch (e) {
      console.log(`${year}: 실패 ${e.message}`);
    }
  }
  if (!all.length) { console.error('가져온 대회가 없어서 races.json을 바꾸지 않아요'); process.exit(1); }

  // 같은 날짜·이름 중복 제거 후 날짜순 정렬
  const seen = new Set();
  const races = all.filter((r) => {
    const k = r.date + '|' + r.name;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  }).sort((a, b) => a.date.localeCompare(b.date));

  fs.writeFileSync('races.json', JSON.stringify({ updated: new Date().toISOString(), races }, null, 1));
  console.log(`저장: ${races.length}건`);
})();

