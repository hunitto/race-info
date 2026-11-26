// 대회 일정 사이트를 읽어서 races.json 만들기 (GitHub Actions에서 하루 1번 실행)
// 수집 사이트: 러닝위키, 마라톤온라인(roadrun.co.kr 일정)
'use strict';
const fs = require('fs');

const UA = 'Mozilla/5.0 (race-info collector)';
const TRAIL = /트레일|trail|산악|스카이|클라임|climb/i;

// HTML 태그 제거 + 특수문자 변환
function text(s) {
  return String(s || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ').trim();
}

function ymd(year, m, d) {
  return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

async function get(url, encoding = 'utf-8') {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`${res.status}`);
  return new TextDecoder(encoding).decode(await res.arrayBuffer());
}

// ---------- 러닝위키 ----------
function wikiCell(row, n) {
  const m = row.match(new RegExp(`<td class="column-${n}">([\\s\\S]*?)</td>`));
  return m ? m[1] : '';
}

async function wiki(year) {
  const html = await get(`https://runningwikii.com/entry/${year}-marathon-running-schedule/`);
  const races = [];
  for (const row of html.match(/<tr class="row-\d+">[\s\S]*?<\/tr>/g) || []) {
    const d = text(wikiCell(row, 1)).match(/(\d{1,2})월\s*(\d{1,2})일/);
    if (!d) continue;
    const c2 = wikiCell(row, 2);
    const a = c2.match(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    const name = text(a ? a[2] : c2.replace(/<span class="race-courses">[\s\S]*?<\/span>/, ''));
    if (!name) continue;
    const cm = c2.match(/<span class="race-courses">([\s\S]*?)<\/span>/);
    const courses = cm ? text(cm[1]) : '';
    const c4 = wikiCell(row, 4);
    const ds = c4.match(/data-start="([^"]*)"/);
    const dd = c4.match(/data-deadline="([^"]*)"/);
    races.push({
      date: ymd(year, d[1], d[2]),
      name,
      courses,
      region: text(wikiCell(row, 3)),
      type: TRAIL.test(name + ' ' + courses) ? 'trail' : 'road',
      regStart: ds ? ds[1] : '',
      regEnd: dd ? dd[1] : '',
      link: a ? a[1] : '',
    });
  }
  return races;
}

// ---------- 마라톤온라인 (지역별로 받아서 지역 정보 붙임, 사이트가 EUC-KR이라 지역명도 EUC-KR로 보냄) ----------
const AREAS = {
  '서울': '%BC%AD%BF%EF', '경기': '%B0%E6%B1%E2', '인천': '%C0%CE%C3%B5', '강원': '%B0%AD%BF%F8',
  '충북': '%C3%E6%BA%CF', '충남': '%C3%E6%B3%B2', '대전': '%B4%EB%C0%FC', '전북': '%C0%FC%BA%CF',
  '전남': '%C0%FC%B3%B2', '광주': '%B1%A4%C1%D6', '경북': '%B0%E6%BA%CF', '대구': '%B4%EB%B1%B8',
  '경남': '%B0%E6%B3%B2', '부산': '%BA%CE%BB%EA', '울산': '%BF%EF%BB%EA', '제주': '%C1%A6%C1%D6',
  '세종': '%BC%BC%C1%BE', '해외': '%C7%D8%BF%DC', '기타': '%B1%E2%C5%B8',
};

async function roadrun(year) {
  const races = [];
  for (const [area, code] of Object.entries(AREAS)) {
    const html = await get(`http://www.roadrun.co.kr/schedule/list.php?syear_key=${year}&area_key=${code}`, 'euc-kr');
    for (const row of html.split(/<tr>\s*<td width="18%">/).slice(1)) {
      const d = row.match(/size="4"[^>]*>(\d{1,2})\/(\d{1,2})</);
      const a = row.match(/view\.php\?no=(\d+)[^>]*>([\s\S]*?)<\/a>/);
      if (!d || !a) continue;
      const name = text(a[2]);
      if (!name || name.includes('대회취소')) continue;
      const cm = row.match(/<font size="2" color="#990000">([\s\S]*?)<\/font>/);
      const courses = cm ? text(cm[1]).replace(/,/g, ' · ') : '';
      races.push({
        date: ymd(year, d[1], d[2]),
        name,
        courses,
        region: area,
        type: TRAIL.test(name + ' ' + courses) ? 'trail' : 'road',
        regStart: '',
        regEnd: '',
        link: `http://www.roadrun.co.kr/schedule/view.php?no=${a[1]}`,
      });
    }
  }
  return races;
}

// 같은 대회 판단용 이름 (공백·회차·연도·기호 제거)
function key(name) {
  return name.toLowerCase()
    .replace(/제?\s*\d+\s*회/g, '')
    .replace(/20\d\d/g, '')
    .replace(/[^0-9a-z가-힣]/g, '');
}

(async () => {
  const y = new Date().getFullYear();
  const all = [];
  for (const [label, fn] of [['러닝위키', wiki], ['마라톤온라인', roadrun]]) {
    for (const year of [y, y + 1]) {
      try {
        const list = await fn(year);
        console.log(`${label} ${year}: ${list.length}건`);
        all.push(...list);
      } catch (e) {
        console.log(`${label} ${year}: 실패 ${e.message}`);
      }
    }
  }
  if (!all.length) { console.error('가져온 대회가 없어서 races.json을 바꾸지 않아요'); process.exit(1); }

  // 같은 날짜에 이름이 같거나 한쪽이 다른 쪽을 포함하면 같은 대회로 보고 먼저 들어온 것(러닝위키)을 남김
  const races = [];
  for (const r of all) {
    const k = key(r.name);
    const dup = races.some((x) => {
      if (x.date !== r.date) return false;
      const xk = key(x.name);
      return xk === k || (k.length >= 4 && xk.includes(k)) || (xk.length >= 4 && k.includes(xk));
    });
    if (!dup) races.push(r);
  }
  races.sort((a, b) => a.date.localeCompare(b.date));

  fs.writeFileSync('races.json', JSON.stringify({ updated: new Date().toISOString(), races }, null, 1));
  console.log(`저장: ${races.length}건`);
})();
