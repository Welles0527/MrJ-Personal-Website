const origin = 'https://www.scdc.sh.cn';
const channels = ['rdxx', 'lg-kpzs', 'xg-mtbd'];

async function readChannel(channel) {
  const response = await fetch(origin + '/' + channel + '/index.html', {
    signal: AbortSignal.timeout(9500), redirect: 'error'
  });
  if (!response.ok) throw Error('CDC HTTP ' + response.status);
  const html = await response.text();
  const items = [];
  for (const row of html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const link = row[1].match(/<a\b[^>]*href=["'](\/[a-z-]+\/\d{8}\/[\w-]+\.html)["'][^>]*>([\s\S]*?)<\/a>/i);
    const date = row[1].match(/<span\b[^>]*class=["']time["'][^>]*>\s*(\d{4}-\d{2}-\d{2})\s*<\/span>/i)?.[1];
    // The directory date can be a migration date. Use the published date beside the title.
    if (!link || !link[1].startsWith('/' + channel + '/') || !date || !Number.isFinite(Date.parse(date))) continue;
    const title = link[2].replace(/<[^>]+>/g, '').replace(/&nbsp;/g,' ').replace(/&quot;/g,'"').replace(/&amp;/g,'&').trim();
    if (title) items.push({title, date, url:origin + link[1]});
  }
  if (!items.length) throw Error('No dated CDC articles');
  return items.sort((a,b)=>b.date.localeCompare(a.date));
}

const publisher = 'https://cpma.org.cn';
const archiveRoot = '/zhyfyxh/jksj07/';
const fluRoot = '/zhyfyxh/jksj06/';
const olderWeeks = new Map();

function plain(html) {
  return html.replace(/<[^>]*>/g,'').replace(/&(?:nbsp|ensp|emsp|#160);|\s/g,'').replace(/％/g,'%');
}

async function reportPage(path, signal) {
  const response = await fetch(publisher + path, {signal, redirect:'error'});
  if (!response.ok) throw Error('Weekly report HTTP ' + response.status);
  return response.text();
}

async function directory(root, page, signal) {
  const html = await reportPage(root + (page === 1 ? 'new_list' : 'new_list_' + page) + '.shtml',signal);
  const entries = [];
  for (const row of html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const path = row[1].match(/href=["'](\/zhyfyxh\/jksj0[67]\/\d{6}\/[\da-f]+\.shtml)["']/i)?.[1];
    const label = plain(row[1]);
    const week = label.match(/(20\d{2})年第(\d{1,2})周/);
    const date = label.match(/20\d{2}-\d{2}-\d{2}/)?.[0];
    if (!path?.startsWith(root) || !week || !date || !Number.isFinite(Date.parse(date))) continue;
    if (!label.includes(root === fluRoot ? '中国流感监测周报' : '全国急性呼吸道传染病哨点监测情况')) continue;
    entries.push({year:+week[1],week:+week[2],date,url:publisher + path});
  }
  if (!entries.length) throw Error('Weekly report index unavailable');
  return entries.sort((a,b)=>b.year-a.year || b.week-a.week);
}

function readSentinel(html, entry) {
  const text = plain(html);
  if (!text.includes(entry.year+'年第'+entry.week+'周') || !text.includes('全国哨点医院')) throw Error('Wrong report');
  const table = [...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)]
    .map(match=>match[1]).find(t=>plain(t).includes('门急诊流感样病例'));
  const rows = [...(table || '').matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
    .map(row=>[...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(cell=>plain(cell[1])));
  // Table 1 contains two populations. Never read the inpatient column or infer a missing rate.
  if (rows[0]?.[1] !== '门急诊流感样病例' || rows[1]?.[0] !== '第'+entry.week+'周' ||
      !rows[1]?.[1]?.includes('较上周')) throw Error('Unrecognized outpatient columns');
  function metric(name) {
    const row = rows.find(r=>r[0] === name);
    if (!row || !/^\d+(?:\.\d+)?%?$/.test(row[1])) return null;
    const value = parseFloat(row[1]);
    if (value>100) return null;
    const raw = row[2]?.replace(/[−－]/g,'-').replace(/＋/g,'+');
    const change = /^[+-]?\d+(?:\.\d+)?$/.test(raw) && Math.abs(+raw)<=100 ? +raw : null;
    return {value,change};
  }
  const flu = metric('流感病毒'), covid = metric('新型冠状病毒');
  if (!flu && !covid) throw Error('No measured rates');
  const level = text.match(/全国流感活动(?:整体|总体)?处于(低|中|高|较高|极高)流行水平/)?.[1];
  const period = text.match(/第\d+周[（(](20\d{2}年\d{1,2}月\d{1,2}日[—－–至~-]+(?:20\d{2}年)?(?:\d{1,2}月)?\d{1,2}日)[）)]/)?.[1];
  return {...entry,period,flu,covid,level:level ? level+'流行水平' : null,
    hmpv:metric('人偏肺病毒'), rhinovirus:metric('鼻病毒'), rsv:metric('呼吸道合胞病毒')};
}

async function readWeek(entry, signal, historical) {
  const saved = olderWeeks.get(entry.url);
  if (historical && saved && Date.now()-saved.at < 2*3600000) return saved.data;
  const html = await reportPage(entry.url.slice(publisher.length), signal);
  const data = readSentinel(html,entry);
  if (historical && data.flu && data.covid) {
    if (olderWeeks.size>=12) olderWeeks.delete(olderWeeks.keys().next().value);
    olderWeeks.set(entry.url,{at:Date.now(),data});
  }
  return data;
}

async function sentinel(signal) {
  const entries = await directory(archiveRoot,1,signal);
  const weeks = await Promise.all(entries.slice(0,6).map((entry,i)=>
    readWeek(entry,signal,i>0).catch(()=>({...entry,unavailable:true}))));
  return {weeks,entries};
}

async function influenza(signal) {
  const [entry] = await directory(fluRoot,1,signal);
  const text = plain(await reportPage(entry.url.slice(publisher.length),signal));
  if (!text.includes(entry.year+'年第'+entry.week+'周') || !text.includes('中国流感监测周报')) throw Error('Wrong influenza report');
  const summary = text.match(/监测数据显示[，,]([^。]{1,240})/)?.[1] || '';
  const direction = /(?:略有|小幅|持续|明显|有所|继续)?(?:上升|下降|持平|稳定|波动)/;
  const shared = summary.match(/南、北方省份流感病毒检测阳性率([^，,；。]+)/)?.[1];
  function region(area) {
    const phrase = shared || summary.match(new RegExp(area+'方省份(?:流感病毒检测阳性率)?([^，,；。]+)'))?.[1];
    return phrase?.match(direction)?.[0] || null;
  }
  const count = text.match(/全国共报告(\d+)起流感样病例暴发疫情/)?.[1];
  return {...entry,south:region('南'),north:region('北'),outbreaks:count===undefined ? null : Number(count)};
}

async function monitoring() {
  const signal = AbortSignal.timeout(11000);
  const [main,flu,second,third] = await Promise.allSettled([
    sentinel(signal),influenza(signal),directory(archiveRoot,2,signal),directory(archiveRoot,3,signal)
  ]);
  const entries = [main.value?.entries,second.value,third.value].flatMap(rows=>rows || []);
  const archive = [...new Map(entries.map(entry=>[entry.url,entry])).values()];
  return {weeks:main.value?.weeks || [],influenza:flu.value || null,archive,
    incompleteArchive:[main,second,third].some(result=>result.status==='rejected')};
}

exports.main = async event => {
  const headers = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'};
  if (event.httpMethod !== 'GET') return {statusCode:405,headers,body:''};
  const [results, reports] = await Promise.all([Promise.allSettled(channels.map(readChannel)),monitoring()]);
  const feeds = {};
  for (const [i,result] of results.entries()) {
    if (result.status === 'fulfilled') feeds[channels[i]] = result.value;
    else console.warn(channels[i],result.reason.message);
  }
  const ok = Object.keys(feeds).length > 0 || reports.weeks.length > 0 || !!reports.influenza;
  return {statusCode:ok ? 200 : 502,headers,body:JSON.stringify({feeds,reports,syncedAt:ok ? new Date().toISOString() : null})};
};
