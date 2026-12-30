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
const cdcRoot = 'https://www.chinacdc.cn/jksj/jksj04_14275/';
const cdcFluRoot = 'https://www.chinacdc.cn/jksj/jksj04_14249/';
const cnicRoot = 'https://ivdc.chinacdc.cn/cnic/zyzx/lgzb/';
const olderWeeks = new Map();

function plain(html) {
  return html.replace(/<[^>]*>/g,'').replace(/&(?:nbsp|ensp|emsp|#160);|\s/g,'').replace(/％/g,'%')
    .replace(/&(?:mdash|ndash|minus|#8722);/gi,'-').replace(/&#(?:x3000|12288);/gi,'');
}

async function reportPage(url, signal) {
  const response = await fetch(url, {signal, redirect:'error', cache:'no-store'});
  if (!response.ok) throw Error('Weekly report HTTP ' + response.status);
  return response.text();
}

async function directory(root, page, signal) {
  const html = await reportPage(publisher + root + (page === 1 ? 'new_list' : 'new_list_' + page) + '.shtml',signal);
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

// The official bulletins use dated relative links. Never follow links outside their report column.
async function officialDirectory(root, historyPage, signal=AbortSignal.timeout(4000)) {
  const html = await reportPage(historyPage ? root+'index_'+historyPage+'.html' : root,signal);
  const entries = [];
  const topic = root===cdcRoot ? '全国急性呼吸道传染病哨点监测情况' : '中国流感监测周报';
  for (const anchor of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = anchor[1].match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
    const label = plain((anchor[1].match(/\btitle\s*=\s*["']([^"']+)["']/i)?.[1] || '') + anchor[2]);
    // CNIC labels links "2026 第51周"; the two CDC columns use the full bulletin title.
    const week = label.match(/(20\d{2})年?第(\d{1,2})周/);
    if (!href || (root!==cnicRoot && !label.includes(topic)) || !week || +week[2]<1 || +week[2]>53) continue;
    let url;
    try { url = new URL(href,root); } catch { continue; }
    if (url.protocol==='http:') url.protocol='https:';
    url.hash = url.search = '';
    if (!url.href.startsWith(root)) continue;
    const stamp = url.href.slice(root.length).match(/^\d{6}\/t(20\d{2})(\d{2})(\d{2})_\d+\.html?$/i);
    if (!stamp) continue;
    const date = root===cnicRoot
      ? html.slice(anchor.index+anchor[0].length,anchor.index+anchor[0].length+130).match(/span_02[^>]*>\s*\(?(\d{4}-\d{2}-\d{2})/)?.[1] || stamp.slice(1).join('-')
      : stamp.slice(1).join('-');
    if (!Number.isFinite(Date.parse(date))) continue;
    const entry = {year:+week[1],week:+week[2],date,url:url.href};
    if (historyPage!==undefined) {
      const summary = html.slice(anchor.index+anchor[0].length,anchor.index+anchor[0].length+400);
      entry.range = reportRange(reportPeriod(plain(summary)));
    }
    entries.push(entry);
  }
  if (!entries.length) throw Error('No official weekly bulletins');
  if (historyPage!==undefined) return {entries,more:html.includes('index_'+(historyPage+1)+'.html')};
  return entries;
}

// Source order breaks ties only. A lagging reprint must never replace a more recent issue.
function groupIssues(...lists) {
  const groups = new Map();
  for (const item of lists.flat()) {
    const key = item.year*100+item.week;
    if (!groups.has(key)) groups.set(key,[]);
    const issue = groups.get(key);
    if (!issue.some(other=>other.url===item.url)) issue.push(item);
  }
  return [...groups.keys()].sort((a,b)=>b-a).map(key=>groups.get(key));
}

function reportPeriod(text) {
  return text.match(/第\d+周[（(](20\d{2}年\d{1,2}月\d{1,2}日[—－–至~-]+(?:20\d{2}年)?(?:\d{1,2}月)?\d{1,2}日)[）)]/)?.[1];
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
  const activity = text.match(/全国流感活动([^，。；、！：]{2,18})[，。；]/)?.[1];
  const period = reportPeriod(text);
  return {...entry,period,flu,covid,activity,level:level ? level+'流行水平' : null,
    hmpv:metric('人偏肺病毒'), rhinovirus:metric('鼻病毒'), rsv:metric('呼吸道合胞病毒')};
}

function readInfluenza(html, entry) {
  const text = plain(html);
  if (!text.includes(entry.year+'年第'+entry.week+'周') || !text.includes('中国流感监测周报')) throw Error('Wrong influenza report');
  const summary = text.match(/监测数据显示[，,]([^。]{1,240})/)?.[1] || '';
  const direction = /(?:略有|小幅|持续|明显|有所|继续)?(?:上升|下降|持平|稳定|波动)/;
  const shared = summary.match(/南、北方省份流感病毒检测阳性率([^，,；。]+)/)?.[1];
  function region(area) {
    const phrase = shared || summary.match(new RegExp(area+'方省份(?:流感病毒检测阳性率)?([^，,；。]+)'))?.[1];
    return phrase?.match(direction)?.[0] || null;
  }
  const count = text.match(/全国(?:共)?报告(\d+)起流感样病例暴发疫情/)?.[1];
  const south = region('南'), north = region('北');
  if (!south && !north && count===undefined) throw Error('No influenza summary');
  return {...entry,south,north,outbreaks:count===undefined ? null : Number(count)};
}

async function readIssue(issue,parse,signal,historical=false) {
  if (!issue) return null;
  for (const entry of issue) {
    if (signal.aborted) break;
    const saved = olderWeeks.get(entry.url);
    if (historical && saved && Date.now()-saved.at < 2*3600000) return saved.data;
    try {
      const timeout = AbortSignal.any([signal,AbortSignal.timeout(3500)]);
      const data = parse(await reportPage(entry.url,timeout),entry);
      if (historical && data.flu && data.covid) {
        if (olderWeeks.size>=64) olderWeeks.delete(olderWeeks.keys().next().value);
        olderWeeks.set(entry.url,{at:Date.now(),data});
      }
      return data;
    } catch {
      // Only try another copy of this exact year and week.
    }
  }
  return {...issue[0],unavailable:true};
}

// Use only the surveillance interval printed in a report, including weeks spanning two years.
function reportRange(period) {
  const parts = period?.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日[—－–至~-]+(?:(\d{4})年)?(?:(\d{1,2})月)?(\d{1,2})日$/);
  if (!parts) return null;
  const [,year,month,day,endYear=year,endMonth=month,endDay] = parts;
  const iso = (y,m,d)=>y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0');
  const start = iso(year,month,day), end = iso(endYear,endMonth,endDay);
  if (Date.parse(end)-Date.parse(start)!==6*86400000 ||
      !new Date(start).toISOString().startsWith(start) || !new Date(end).toISOString().startsWith(end)) return null;
  return {start,end};
}

// Adjacent months share the same directory pages. Cache in-flight reads as well as results.
const historyPages = new Map();
function historyIndex(page,signal) {
  const saved = historyPages.get(page);
  if (saved && Date.now()-saved.at < 2*3600000) return saved.promise;
  const promise = officialDirectory(cdcRoot,page,AbortSignal.any([signal,AbortSignal.timeout(3500)]));
  historyPages.set(page,{at:Date.now(),promise});
  promise.catch(()=>historyPages.delete(page));
  return promise;
}

async function calendarMonth(month) {
  const signal = AbortSignal.timeout(11000);
  const today = new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  if (month>today.slice(0,7) || month<'2024-01') return {weeks:[],incomplete:false};
  const overlaps = range=>range.start.slice(0,7)<=month && range.end.slice(0,7)>=month;
  const candidates = [];
  for (let page=0; ;page++) {
    const {entries,more} = await historyIndex(page,signal);
    for (const {range,...entry} of entries) {
      // A missing index summary only widens the search. The article must supply the dates.
      if (range ? overlaps(range) : entry.date>=month+'-01' && Date.parse(entry.date)-Date.parse(month+'-01')<52*86400000) {
        candidates.push(entry);
      }
    }
    if (!more || entries.some(e=>e.range && e.range.start<=month+'-01')) break;
  }
  const reports = await Promise.all(groupIssues(candidates).slice(0,8)
    .map(issue=>readIssue(issue,readSentinel,signal,true)));
  const weeks = [];
  let incomplete = false;
  for (const report of reports) {
    const range = reportRange(report.period);
    if (!range || !report.flu || !report.covid) incomplete = true;
    if (range && overlaps(range)) weeks.push({...report,...range});
  }
  return {weeks,incomplete};
}

async function monitoring() {
  const signal = AbortSignal.timeout(11000);
  const archivePages = Promise.allSettled([directory(archiveRoot,2,signal),directory(archiveRoot,3,signal)]);
  const [cdc,cnic,cdcFlu,reprints,fluReprints] = await Promise.allSettled([
    officialDirectory(cdcRoot),officialDirectory(cnicRoot),officialDirectory(cdcFluRoot),
    directory(archiveRoot,1,AbortSignal.timeout(4000)),directory(fluRoot,1,AbortSignal.timeout(4000))
  ]);
  const reports = groupIssues(cdc.value || [],reprints.value || []);
  const flu = groupIssues(cnic.value || [],cdcFlu.value || [],fluReprints.value || []);
  const [weeks,influenza,older] = await Promise.all([
    Promise.all(reports.slice(0,6).map((issue,i)=>readIssue(issue,readSentinel,signal,i>0))),
    readIssue(flu[0],readInfluenza,signal),archivePages
  ]);
  const archive = groupIssues(reports.map(issue=>issue[0]),...older.map(page=>page.value || []))
    .map(issue=>issue[0]);
  return {weeks,influenza,archive,
    incompleteArchive:[reprints,...older].some(result=>result.status==='rejected'),
    official:{sentinel:!!cdc.value,influenza:!!(cnic.value || cdcFlu.value)}};
}

exports.main = async event => {
  const headers = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'};
  if (event.httpMethod !== 'GET') return {statusCode:405,headers,body:''};
  const query = event.queryStringParameters || event.queryString || {};
  const month = typeof query==='string' ? new URLSearchParams(query).get('healthMonth') : query.healthMonth;
  if (month!=null) {
    if (typeof month!=='string' || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) return {statusCode:400,headers,body:'{}'};
    try {
      return {statusCode:200,headers,body:JSON.stringify(await calendarMonth(month))};
    } catch {
      return {statusCode:502,headers,body:JSON.stringify({weeks:[],incomplete:true})};
    }
  }
  const [results, reports] = await Promise.all([Promise.allSettled(channels.map(readChannel)),monitoring()]);
  const feeds = {};
  for (const [i,result] of results.entries()) {
    if (result.status === 'fulfilled') feeds[channels[i]] = result.value;
    else console.warn(channels[i],result.reason.message);
  }
  const ok = Object.keys(feeds).length > 0 || reports.weeks.length > 0 || !!reports.influenza;
  return {statusCode:ok ? 200 : 502,headers,body:JSON.stringify({feeds,reports,syncedAt:ok ? new Date().toISOString() : null})};
};
