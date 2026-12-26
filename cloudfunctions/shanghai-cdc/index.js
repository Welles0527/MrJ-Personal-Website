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

exports.main = async event => {
  const headers = {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'};
  if (event.httpMethod !== 'GET') return {statusCode:405,headers,body:''};
  const results = await Promise.allSettled(channels.map(readChannel));
  const feeds = {};
  for (const [i,result] of results.entries()) {
    if (result.status === 'fulfilled') feeds[channels[i]] = result.value;
    else console.warn(channels[i],result.reason.message);
  }
  const ok = Object.keys(feeds).length > 0;
  return {statusCode:ok ? 200 : 502,headers,body:JSON.stringify({feeds,syncedAt:ok ? new Date().toISOString() : null})};
};
