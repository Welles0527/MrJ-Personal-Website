(() => {
  const ronnie = "Ronnie O'Sullivan";
  const judd = 'Judd Trump', hendry = 'Stephen Hendry', higgins = 'John Higgins', williams = 'Mark Williams';
  const players = {
    [hendry]: '斯蒂芬·亨德利', 'Steve Davis': '史蒂夫·戴维斯', 'Ray Reardon': '雷·里尔顿',
    'Alex Higgins': '亚历克斯·希金斯', 'Terry Griffiths': '特里·格里菲斯', 'Cliff Thorburn': '克里夫·桑本',
    'Paul Hunter': '保罗·亨特', 'Alfie Burden': '阿尔菲·伯顿', 'Joe Perry': '乔·佩里',
    'Robert Milkins': '罗伯特·米尔金斯', 'Doug Mountjoy': '道格·蒙特乔伊', 'Anthony Hamilton': '安东尼·汉密尔顿',
    'Stuart Bingham': '斯图尔特·宾汉姆', 'Thepchaiya Un-Nooh': '塔猜亚·乌诺', 'Gary Wilson': '加里·威尔逊',
    'Yan Bingtao': '颜丙涛', 'Fan Zhengyi': '范争一', 'Lei Peifan': '雷佩凡', 'Jimmy White': '吉米·怀特'
  };
  const localName = name => players[name] || playerMeta[name]?.[0] || playerMeta[name.replace("'", '’')]?.[0] || name;
  const escape = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const wst = 'https://www.wst.tv', wpbsa = 'https://www.wpbsa.com';
  const weeksSource = ['WPBSA 排名纪录', wpbsa + '/rankings/ranking-records/'];
  const agesSource = ['SnookerHQ', 'https://snookerhq.com/records/youngest-oldest-ranking-event-winners/'];
  const official = '官方统计', compiled = '官方资料汇总', independent = '非官方统计';
  // Static rows are dated separately from cloud fetches. Column 2 is the comparable value.
  const books = [
    { id: 'maximums', title: '职业 147 次数', icon: 'target', unit: '杆', source: compiled,
      links: [['WST 官方 147 名录', wst + '/147s/allofficial147s/']],
      note: '按职业赛官方名录逐杆汇总，显示前十位。', asOf: '名录第 248 杆',
      rows: [[ronnie, 17], [higgins, 13], [hendry, 11], ['Shaun Murphy', 10], [judd, 9],
        ['Stuart Bingham', 9], ['Thepchaiya Un-Nooh', 8], ['Ding Junhui', 7], ['Gary Wilson', 6], ['Mark Selby', 6]] },
    { id: 'crown', title: '大满贯俱乐部', icon: 'crown', unit: '冠', source: compiled,
      links: [['世锦赛', wst + '/worldchampionship/'], ['英锦赛', wst + '/ukchampionship/'], ['大师赛', wst + '/themasters/'],
        ['1972 年世锦赛', wst + '/snookerforbeginners/whoarethebestplayers/']],
      note: '三项赛事都至少夺冠一次，按三大赛冠军总数排名。', asOf: '三大赛均至 2026 年',
      rows: [[ronnie, 23, 7, 8, 8], [hendry, 18, 7, 5, 6], ['Steve Davis', 15, 6, 6, 3], ['Mark Selby', 10, 4, 3, 3],
        [higgins, 9, 4, 3, 2], [williams, 7, 3, 2, 2], ['Neil Robertson', 6, 1, 3, 2], [judd, 6, 1, 3, 2],
        ['Alex Higgins', 5, 2, 1, 2], ['Shaun Murphy', 4, 1, 1, 2], ['Terry Griffiths', 3, 1, 1, 1]] },
    { id: 'titles', title: '排名赛冠军数', icon: 'trophy', unit: '冠', source: official,
      links: [['WPBSA 排名赛冠军榜', wpbsa + '/about-us/history/ranking-event-winners/']],
      note: '职业生涯排名赛冠军前十名，不含小型排名赛及邀请赛。', asOf: '截至 2026 苏格兰公开赛',
      rows: [[ronnie, 41], [hendry, 36], [higgins, 33], [judd, 32], ['Steve Davis', 28], [williams, 27],
        ['Neil Robertson', 26], ['Mark Selby', 26], ['Ding Junhui', 15], ['Shaun Murphy', 13]] },
    { id: 'centuries', title: '单杆破百次数', icon: 'cue', unit: '杆', source: independent,
      links: [['SnookerInfo', 'https://snookerinfo.co.uk/']], asOf: '截至 2026-12-22',
      note: '职业生涯单杆得分达到 100 分的次数，列出前十位，包含满分杆。',
      rows: [[ronnie, 1343], [judd, 1173], [higgins, 1082], ['Neil Robertson', 1059], ['Mark Selby', 981],
        ['Shaun Murphy', 798], [hendry, 777], ['Ding Junhui', 742], [williams, 716], ['Mark Allen', 705]] },
    { id: 'fastest', title: '最快 147', icon: 'bolt', unit: '', source: '官方纪录',
      links: [['WST 满分杆纪录', wst + '/147s/fascinatingfactsabout147s/'], ['计时说明', 'https://www.guinnessworldrecords.com/world-records/fastest-147-break-in-snooker']],
      note: 'WST 采用重新核定的用时。早期报道的 5 分 20 秒指同一杆。', asOf: '1997 年世锦赛',
      rows: [[ronnie, 308, 1997, 'World Championship']] },
    { id: 'seasons', title: '单赛季排名赛冠军数', icon: 'star', unit: '冠', source: compiled,
      links: [['WST 单赛季纪录', wst + '/news/2024/march/24/trump-wins-fifth-title-of-marvellous-season/'],
        ['WPBSA 球员档案', wpbsa + '/player/judd-trump/']],
      note: '只列单赛季至少获得 5 个排名赛冠军的成绩。同一球员可多次上榜。', asOf: '历史纪录自 1990/91 赛季起',
      rows: [[judd, 6, '2019/20'], [hendry, 5, '1990/91'], ['Ding Junhui', 5, '2013/14'], ['Mark Selby', 5, '2016/17'],
        [ronnie, 5, '2017/18'], [judd, 5, '2020/21'], [judd, 5, '2023/24']] },
    { id: 'youngest', title: '最年轻排名赛冠军', icon: 'flower', unit: '岁', source: independent,
      links: [agesSource, ['WPBSA 历史纪录', wpbsa + '/about-us/history/full-history/']],
      note: '按夺冠当天的年龄从小到大排列，每人只计最年轻的一次。', asOf: '夺冠年龄前十',
      rows: [[ronnie, 17, 358, '1993 英锦赛'], ['Ding Junhui', 18, 2, '2005 中国公开赛'], [hendry, 18, 285, '1987 大奖赛'],
        ['Paul Hunter', 19, 103, '1998 威尔士公开赛'], [higgins, 19, 158, '1994 大奖赛'], ['Yan Bingtao', 19, 162, '2019 里加大师赛'],
        [williams, 20, 319, '1996 威尔士公开赛'], ['Fan Zhengyi', 21, 31, '2022 欧洲大师赛'],
        ['Lei Peifan', 21, 198, '2024 苏格兰公开赛'], [judd, 21, 226, '2011 中国公开赛']] },
    { id: 'oldest', title: '最年长排名赛冠军', icon: 'shield', unit: '岁', source: independent,
      links: [agesSource, ['WST 夺冠报道', wst + '/news/2025/october/13/williams-crushes-murphy-and-sets-new-record/']],
      note: '按夺冠当天的年龄从大到小排列，每人只计最年长的一次。', asOf: '夺冠年龄前十',
      rows: [[williams, 50, 206, '2025 西安大奖赛'], ['Ray Reardon', 50, 14, '1982 职业球员锦标赛'],
        [higgins, 49, 323, '2025 巡回锦标赛'], ['Alfie Burden', 48, 364, '2025 单局限时赛'], [ronnie, 48, 47, '2024 世界大奖赛'],
        ['Joe Perry', 47, 205, '2022 威尔士公开赛'], ['Robert Milkins', 46, 350, '2023 威尔士公开赛'], ['Barry Hawkins', 46, 312, '2026 威尔士公开赛'],
        ['Doug Mountjoy', 46, 221, '1989 经典赛'], ['Anthony Hamilton', 45, 221, '2017 德国大师赛']] },
    { id: 'weeks', title: '世界第一累计周数', icon: 'clock', unit: '周', source: official, links: [weeksSource],
      note: '按 WPBSA 已公布的累计周数排名。未公布的周数不作推算。', asOf: '截至 2026-08-03',
      rows: [[hendry, 471], [ronnie, 389], ['Steve Davis', 365], ['Ray Reardon', 362], ['Mark Selby', 350], [judd, 221],
        [higgins, 197], [williams, 176], ['Neil Robertson', 69], ['Cliff Thorburn', 56], ['Mark Allen', 16], ['Ding Junhui', 3]] },
    { id: 'leaders', title: '赛季末世界第一', icon: 'flag', unit: '次', source: compiled, links: [weeksSource],
      note: '自 1976/77 赛季起，统计以世界第一身份结束赛季的次数。', asOf: '截至 2025/26 赛季',
      rows: [[hendry, 9], [ronnie, 8], ['Steve Davis', 7], ['Mark Selby', 7], ['Ray Reardon', 5],
        [higgins, 4], [williams, 4], [judd, 4], ['Cliff Thorburn', 1], ['Mark Allen', 1]] }
  ];
  const portraits = {
    "Ronnie O'Sullivan": '465528d0-9f45-11ee-891e-cf1c675ba461.png',
    'John Higgins': '09ede500-9b3d-11ee-aad9-bff8f06264c6.png',
    'Stephen Hendry': './stephen-hendry-seniors.jpg',
    'Shaun Murphy': '77b40e90-9b72-11ee-b325-2f54be7c63b2.png',
    'Stuart Bingham': '1d6bc490-6fe2-11f1-99da-8bc343e463ff.png',
    'Judd Trump': 'b217a330-9b95-11ee-a374-adc81d8d39cb.png',
    'Ding Junhui': '7ba311f0-9b44-11ee-aa3d-53b946c6a0b2.png',
    'Thepchaiya Un-Nooh': '1c75cbd0-6fe2-11f1-b5ab-9f9007ededc8.png',
    'Mark Selby': '2ac033b0-9b8c-11ee-8797-bd4329db509d.png',
    'Gary Wilson': 'a56442a0-9c1d-11ee-a781-83e0e6ce5afb.png'
  };
  const archivePortraits = new Set(['Steve Davis', 'Alex Higgins', 'Terry Griffiths', 'Paul Hunter',
    'Ray Reardon', 'Doug Mountjoy', 'Anthony Hamilton', 'Cliff Thorburn']);
  const portraitUrl = name => {
    if (archivePortraits.has(name)) {
      return 'https://www.worldsnooker.com/wp-content/uploads/2026/12/' + name.toLowerCase().replace(' ', '-') + '-studio-v2.webp';
    }
    const file = portraits[name.replace('’', "'")];
    return file?.startsWith('./') ? file : file ? `https://images.gc.wstservices.co.uk/600x600/${file}` : '';
  };

  const style = document.createElement('style');
  style.textContent = `.record-podium{display:grid;grid-template-areas:"runner champion third";grid-template-columns:1fr 1.12fr 1fr;align-items:end;gap:10px;margin-bottom:12px}.record-podium-card{position:relative;min-width:0;overflow:hidden;border:1px solid var(--line);border-radius:12px;background:var(--card)}.record-podium-card.runner-up{grid-area:runner}.record-podium-card.champion{grid-area:champion;border-color:var(--purple)}.record-podium-card.third{grid-area:third}.record-podium-image{position:relative;height:220px;overflow:hidden;background:var(--card)}.record-podium-card.champion .record-podium-image{height:270px}.record-podium-image img{display:block;width:100%;height:100%;object-fit:contain;object-position:center bottom}.record-podium-rank{position:absolute;top:8px;left:16px;font-size:80px;font-weight:900;line-height:1;color:var(--purple);opacity:.72;pointer-events:none}.record-podium-score{position:absolute;right:12px;bottom:12px;padding:4px 9px;border-radius:6px;background:var(--purple);color:var(--bg);font-size:23px;font-weight:900;line-height:1.1}.record-podium-score small{font-size:11px;margin-left:3px}.record-podium-name{min-height:68px;padding:12px 14px;background:var(--bg);font-size:16px;font-weight:800;line-height:1.35;overflow-wrap:anywhere}.record-podium-name small{display:block;margin-top:4px;color:var(--muted);font-size:12px;font-weight:400}@media(max-width:680px){.record-podium{grid-template-areas:"champion champion" "runner third";grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.record-podium-card.champion .record-podium-image{height:230px}.record-podium-image{height:150px}.record-podium-rank{font-size:58px;left:10px}.record-podium-score{right:8px;bottom:8px;font-size:18px}.record-podium-name{min-height:64px;padding:10px;font-size:14px}.record-podium-name small{font-size:11px}}
    .honour-controls,.honour-heading,.record-source,.honour-card>span{display:flex;align-items:center;gap:10px}
    .honour-controls{flex:none;font-size:13px;font-variant-numeric:tabular-nums;color:var(--muted)}
    .honour-controls button{width:36px;height:36px;display:grid;place-items:center;font:24px/1 sans-serif;border:1px solid var(--border);border-radius:9px;color:var(--text);background:var(--card)}
    .honour-tabs{position:relative;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;margin:20px 0 28px}
    .honour-card{min-width:0;text-align:left;color:var(--text);background:var(--card);padding:15px;border:1px solid var(--border);border-radius:12px;display:grid;gap:6px;font:inherit}
    .honour-card>span{gap:7px;font-size:14px;font-weight:600;color:var(--muted)}
    .honour-card svg{width:17px;height:17px;flex:none;color:var(--purple)}
    .honour-card b{font-size:27px;line-height:1.14;font-variant-numeric:tabular-nums;white-space:nowrap}
    .honour-card small,.record-count small{font-size:12px;color:var(--muted);font-weight:500}
    .honour-summary{display:flex;align-items:center;justify-content:space-between;gap:3px}
    .honour-summary em{font-size:10px;font-style:normal;border-bottom:1px dashed currentColor;white-space:nowrap}
    .honour-card b small,.record-count small{margin-left:3px}
    .honour-card[aria-selected=true]{border-color:var(--purple);background:color-mix(in srgb,var(--purple) 10%,var(--cell));box-shadow:inset 0 0 0 1px var(--purple)}
    .honour-card[aria-selected=true] b,.honour-card[aria-selected=true]>span,.honour-controls button:hover{color:var(--purple)}
    .honour-card:hover,.honour-controls button:hover{border-color:var(--purple)}
    .honour-card:focus-visible,.honour-controls button:focus-visible{outline:2px solid var(--purple);outline-offset:-4px}
    .record-panel{max-width:1200px;margin-inline:auto}
    .honour-heading{flex-wrap:wrap}.honour-heading h2{margin:0;font-size:23px;line-height:1.3}
    .honour-label{border-radius:5px;font-size:12px;color:var(--purple);background:color-mix(in srgb,var(--purple) 12%,var(--cell));padding:4px 8px}
    .honour-label.unofficial{background:var(--card);color:var(--text);border:1px dashed var(--line)}
    .record-intro{margin:8px 0 4px;color:var(--muted);font-size:14px;line-height:1.65}
    .record-source{margin:4px 0 16px;color:var(--muted);font-size:12px;line-height:1.65;gap:4px 14px;flex-wrap:wrap}
    .record-source a{color:var(--purple);text-decoration:none}.record-source a:hover{text-decoration:underline}
    .record-panel>p.record-source:last-child{margin:16px 0}
    .record-list{border:1px solid var(--border);border-radius:12px;overflow:hidden;background:var(--card)}
    .record-row{display:grid;grid-template-columns:40px 46px minmax(140px,1fr) minmax(170px,1fr) minmax(112px,auto);align-items:center;gap:14px;min-height:70px;padding:9px 20px}
    .record-row+.record-row{border-top:1px solid var(--border)}
    .record-rank,.record-count{font-size:22px;font-weight:800;font-variant-numeric:tabular-nums}
    .record-rank{text-align:center;color:var(--muted)}.record-count{text-align:right;white-space:nowrap}
    .record-panel:not(:has(.record-podium)) .record-row:nth-child(-n+3) .record-rank{color:var(--purple)}
    .record-face{display:grid;place-items:center;position:relative;isolation:isolate;overflow:hidden;border-radius:8px;background:var(--cell);color:var(--muted);height:46px;font-size:13px;font-weight:700}
    .record-photo{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:var(--cell)}
    .record-photo[src$="-studio-v2.webp"]{object-position:center top}
    .record-name{font-size:16px;font-weight:700;overflow-wrap:anywhere}.record-name small{display:block;color:var(--muted);font-size:12px;font-weight:400;margin-top:3px}
    .record-detail{font-size:14px;text-align:right;color:var(--muted)}
    .record-meter{background:var(--cell);height:5px;border-radius:6px;overflow:hidden}
    .record-meter i{display:block;height:100%;max-width:100%;background:var(--purple);border-radius:6px}
    .record-speed{display:flex;position:relative;isolation:isolate;overflow:hidden;border-radius:14px;background:linear-gradient(120deg,var(--card) 30%,color-mix(in srgb,var(--purple) 13%,var(--cell)));border:1px solid var(--border);padding:clamp(22px,5vw,66px)}
    .record-speed strong{font-size:clamp(40px,7vw,86px);color:var(--purple);line-height:1}.record-speed small{font-size:.4em;margin:0 .3em}
    .record-speed img{z-index:-1;position:absolute;right:3%;bottom:0;height:98%;width:45%;object-fit:contain;object-position:bottom}
    .record-speed h3{font-size:clamp(18px,2.3vw,30px);margin:30px 0 0}.record-speed p{color:var(--muted);font-size:15px;line-height:1.6;margin:4px 0 0}.record-speed p+p{margin-top:18px}
    @media(max-width:1250px){.honour-card{padding:12px 10px}.honour-card>span{font-size:13px;gap:4px}.honour-card svg{width:15px}.honour-card b{font-size:23px}}
    @media(max-width:1100px){
      .honour-tabs{grid-template-columns:none;grid-auto-flow:column;grid-template-rows:repeat(2,auto);grid-auto-columns:calc((100% - 20px)/3);overflow-x:auto;scroll-snap-type:x proximity;scrollbar-width:thin;padding-bottom:6px}
      .honour-card{scroll-snap-align:start}.record-row{padding:8px 12px;gap:10px}
    }
    @media(min-width:681px) and (max-width:780px){.honour-tabs{grid-auto-columns:calc((100% - 10px)/2)}}
    @media(max-width:680px){
      .honour-controls{gap:7px;font-size:12px}.honour-controls button{width:32px;height:32px}
      .honour-tabs{grid-auto-columns:calc((100% - 8px)/2);gap:8px;margin:15px 0 12px}
      .honour-card{gap:4px;padding:10px}.honour-card>span{font-size:12px}.honour-card b{font-size:22px}.honour-card small{font-size:11px}.honour-summary em{font-size:10px}
      .honour-heading h2{font-size:20px}.record-intro{font-size:13px}.record-source{font-size:11px;gap:4px 10px;margin-bottom:12px}
      .record-row{grid-template-columns:22px 38px minmax(0,1fr) auto;gap:3px 8px;padding:9px 8px;min-height:60px}
      .record-rank{font-size:17px;grid-row:1/3}.record-face{grid-row:1/3;height:38px}.record-name{font-size:13px;grid-column:3;grid-row:1/3}.record-name small{font-size:10px}
      .record-row:has(.record-detail) .record-name{grid-row:1}.record-row:has(.record-detail) .record-name small,.record-meter{display:none}
      .record-detail{grid-row:2;grid-column:3/-1;text-align:left;font-size:11px}
      .record-count{grid-column:4;grid-row:1/3;font-size:18px}.record-detail+.record-count{grid-row:1;font-size:16px}
      .record-count small{font-size:10px}.record-speed{padding:21px 14px}.record-speed img{right:-6%;width:55%}.record-speed p{font-size:12px}
    }
    @media(max-width:359px){.honour-card>span svg{display:none}.honour-card{padding:9px 6px}.honour-card b{font-size:20px}.honour-card small{font-size:10px}.honour-summary em{font-size:9px}}`;
  document.head.append(style);

  let selected = 0;
  let snapshot;
  let lastAttempt = 0;
  let loading = false;
  const day = value => new Date(value).toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
  function currentBook(book) {
    const { id } = book;
    if (book.source === independent) return book;
    const data = id === 'maximums' ? snapshot?.maximums : snapshot?.honours?.[id === 'leaders' ? 'weeks' : id];
    const backup = { ...book, update: '资料核对 2026-12-26' };
    if (!data || !Number.isFinite(Date.parse(data.fetchedAt || data.checkedAt))) return backup;
    let rows = data.rows, asOf = book.asOf;
    if (id === 'maximums') {
      if (!(data.total >= 248) || !Array.isArray(data.players)) return backup;
      rows = data.players.slice(0, 10).map(p => [p?.name, p?.count]);
      asOf = '名录共 ' + data.total + ' 杆';
    }
    if (id === 'titles' && Array.isArray(rows)) {
      rows = rows.filter((row, i) => i < 10 || row?.[1] === rows[9]?.[1]);
      asOf = '截至 ' + (data.label === '2026 Scottish Open' ? '2026 苏格兰公开赛' : data.label);
    }
    if (id === 'leaders') {
      rows = data.leaders;
      asOf = '截至 ' + data.season + ' 赛季';
    }
    if (id === 'weeks') asOf = '截至 ' + data.label;
    if (id === 'crown' && Array.isArray(data.years)) asOf = ['世锦赛', '英锦赛', '大师赛'].map((s, i) => s + ' ' + data.years[i]).join(' · ');
    if (id === 'seasons' && Array.isArray(rows)) {
      if (rows.some(row => !Array.isArray(row) || typeof row[2] !== 'string')) return backup;
      const key = row => row[0] + '/' + row[2];
      rows = [...new Map([...book.rows, ...rows].map(row => [key(row), row])).values()]
        .sort((a, b) => b[1] - a[1] || String(a[2]).localeCompare(String(b[2])));
    }
    if (!Array.isArray(rows) || rows.length < book.rows.length || rows.some(row =>
      !Array.isArray(row) || typeof row[0] !== 'string' || !Number.isInteger(row[1]) || row[1] <= 0)) return backup;
    if (id === 'fastest') {
      const [name, seconds, year, event] = rows[0];
      if (name !== ronnie || seconds !== 308 || year !== 1997) {
        book = { ...book, note: '仅展示 WST 确认的最快一杆。', links: book.links.slice(0, 1) };
      }
      asOf = year + ' 年' + (event === 'World Championship' ? '世锦赛' : event);
    }
    const failed = data.failed || snapshot?.failures?.[id] || snapshot?.failures?.honours;
    let label = failed ? '上次成功同步' : '同步';
    if (id === 'seasons') {
      const eligible = snapshot.honours.titles?.rows?.filter(([, count]) => count >= 5) || [];
      const done = eligible.filter(([name, count]) => data.reviewed?.[name]?.count === count).length;
      label = eligible.length ? '已核对 ' + done + '/' + eligible.length + ' 人 ·' : '球员档案核对';
    }
    return { ...book, rows, asOf, update: label + ' ' + day(data.fetchedAt || data.checkedAt) };
  }

  const ageList = book => book.unit === '岁';
  const duration = seconds => Math.floor(seconds / 60) + '′' + String(seconds % 60).padStart(2, '0') + '″';
  function score(book, [, count, days]) {
    if (book.id === 'fastest') return duration(count);
    const age = ageList(book) ? ` ${escape(days)}<small>天</small>` : '';
    return `${count.toLocaleString('en-US')}<small>${book.unit}</small>${age}`;
  }

  function photo(name) {
    const src = portraitUrl(name) || window.CUE_PLAYER_PHOTO?.(name) || playerPhotos[name];
    const initials = name.split(' ').slice(0, 2).map(p => p[0]).join('');
    return `<span class="record-face">${escape(initials)}${src ? `<img class="record-photo" style="opacity:0" onload="this.style.opacity=1" alt="" src="${escape(src)}" loading="lazy" onerror="this.remove()">` : ''}</span>`;
  }

  function leaderboard(book) {
    const { id, rows } = book;
    const rank = row => rows.findIndex(item => item[1] === row[1] && (!ageList(book) || item[2] === row[2])) + 1;
    const podiumCard = (index, place) => {
      const row = rows[index], name = row[0];
      return `<article class="record-podium-card ${place}"><div class="record-podium-image">
        <img src="${escape(portraitUrl(name) || './player-placeholder.svg')}" alt="${escape(localName(name))}" onerror="this.onerror=null;this.src='./player-placeholder.svg'">
        <span class="record-podium-rank">${rank(row)}</span><span class="record-podium-score">${score(book, row)}</span>
        </div><div class="record-podium-name">${escape(localName(name))}<small>${escape(name)}</small></div></article>`;
    };
    if (id === 'fastest') {
      const [name, seconds, year] = rows[0];
      const original = name === ronnie && seconds === 308 && year === 1997;
      return `<article class="record-speed"><div><strong>${Math.floor(seconds / 60)}<small>分</small>${String(seconds % 60).padStart(2,'0')}<small>秒</small></strong>
        <h3>${escape(localName(name))}</h3><p>${escape(name)}</p>${original ? '<p>1997 年 4 月 21 日 · 世锦赛首轮<br>对手　米克·普莱斯</p>' : ''}
        </div>${portraitUrl(name) ? `<img alt="" src="${escape(portraitUrl(name))}" onerror="this.remove()">` : ''}</article>`;
    }
    const podium = id === 'maximums' ? `<div class="record-podium">${podiumCard(1, 'runner-up')}${podiumCard(0, 'champion')}${podiumCard(2, 'third')}</div>` : '';
    const list = rows.slice(podium ? 3 : 0).map(row => {
      const [name, value, extra, event] = row;
      const detail = id === 'crown' ? `世锦赛 ${extra}　英锦赛 ${event}　大师赛 ${row[4]}` :
        id === 'seasons' ? extra + ' 赛季' : ageList(book) ? event : '';
      return `<div class="record-row" role="listitem"><span class="record-rank">${rank(row)}</span>${photo(name)}
        <span class="record-name">${escape(localName(name))}<small>${escape(name)}</small></span>
        ${detail ? `<span class="record-detail">${escape(detail)}</span>` : `<span class="record-meter"><i style="width:${100 * value / rows[0][1]}%"></i></span>`}
        <span class="record-count">${score(book, row)}</span></div>`;
    }).join('');
    return podium + `<div class="record-list" role="list" aria-label="${book.title}">${list}</div>`;
  }

  function drawRecords(main) {
    const all = books.map(currentBook), book = all[selected];
    const tabs = all.map((item, i) => {
      const first = item.rows[0];
      const value = item.id === 'crown' ? item.rows.length + '<small>人</small>' : score(item, first);
      const badge = item.source === independent ? '<em>非官方</em>' : '';
      return `<button class="honour-card" type="button" role="tab" id="honour-${item.id}" aria-controls="honour-board"
          aria-selected="${i === selected}" tabindex="${i === selected ? 0 : -1}" data-book="${i}">
          <span>${icon(item.icon)}${item.title}</span><b>${value}</b>
          <small class="honour-summary">${escape(localName(first[0]))}${item.id === 'crown' ? ' · ' + first[1] + ' 冠' : ''}${badge}</small></button>`;
    }).join('');
    const links = book.links.map(([name, url]) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${name} ↗</a>`).join(' ');
    const offset = main.querySelector('.honour-tabs')?.scrollLeft || 0;
    main.innerHTML = `<div class="title-row"><div><p class="eyebrow">WORLD SNOOKER CALENDAR</p><h1>荣誉纪录</h1></div>
      <div class="honour-controls"><button type="button" data-step="-1" aria-label="上一项">‹</button><span>${selected + 1} / ${all.length}</span><button type="button" data-step="1" aria-label="下一项">›</button></div></div>
      <div class="honour-tabs" role="tablist" aria-label="荣誉榜单">${tabs}</div>
      <section class="record-panel" role="tabpanel" id="honour-board" aria-labelledby="honour-${book.id}">
        <div class="honour-heading"><h2>${book.title}</h2><span class="honour-label ${book.source === independent ? 'unofficial' : ''}">${book.source}</span></div>
        <p class="record-intro">${book.note}</p>
        <div class="record-source"><span>${escape(book.asOf)} · ${book.update || '资料核对 2026-12-26'}</span>${links}</div>
        ${leaderboard(book)}
        ${book.rows.some(([name]) => archivePortraits.has(name)) ? '<p class="record-source">部分球员肖像来自 <a href="https://www.worldsnooker.com/players/" target="_blank" rel="noopener noreferrer">World Snooker（非官方）↗</a></p>' : ''}
        ${book.id === 'maximums' ? '<p class="record-source">亨德利照片　<a href="https://seniorsnooker.com/players-profiles/stephen-hendry/" target="_blank" rel="noopener">World Seniors Snooker · Monique Limbos ↗</a></p>' : ''}
      </section>`;
    const strip = main.querySelector('.honour-tabs');
    const active = strip.querySelector('[aria-selected="true"]');
    if (strip.scrollWidth > strip.clientWidth) {
      const last = active.offsetLeft + active.offsetWidth - strip.clientWidth;
      strip.scrollLeft = Math.min(active.offsetLeft, Math.max(offset, last));
    }
    const select = (index, focus) => {
      selected = (index + books.length) % books.length;
      drawRecords(main);
      main.querySelector(focus).focus({ preventScroll: true });
    };
    const activeTab = '[role="tab"][aria-selected="true"]';
    strip.onclick = event => {
      const tab = event.target.closest('[data-book]');
      if (tab) select(+tab.dataset.book, activeTab);
    };
    strip.onkeydown = event => {
      const positions = { ArrowLeft: selected - 1, ArrowRight: selected + 1, Home: 0, End: books.length - 1 };
      if (!Object.hasOwn(positions, event.key)) return;
      event.preventDefault();
      select(positions[event.key], activeTab);
    };
    main.querySelectorAll('[data-step]').forEach(button => {
      button.onclick = () => select(selected + Number(button.dataset.step), `[data-step="${button.dataset.step}"]`);
    });
  }

  function applyRecords() {
    const players = document.querySelector('[data-nav="players"]');
    if (players && !document.querySelector('[data-nav="records"]')) {
      const button = players.cloneNode(true);
      button.dataset.nav = 'records';
      button.classList.toggle('active', state.nav === 'records');
      button.innerHTML = `${icon('crown')}荣誉纪录`;
      button.onclick = () => { state.nav = 'records'; document.body.classList.remove('menu-open'); window.scrollTo(0, 0); render(); };
      players.after(button);
    }
    if (state.nav !== 'records') return;
    const main = document.querySelector('main');
    if (!main) return;
    document.querySelector('header .crumb strong').textContent = ' /  荣誉纪录';
    document.body.dataset.activeNav = 'records';
    snapshot ||= window.CueScoreCache?.read() || window.CUE_LIVE_SCORES;
    drawRecords(main);
    refreshRecords();
  }

  async function refreshRecords() {
    if (loading || Date.now() - lastAttempt < 5 * 60 * 1000 || !window.CUE_LOAD_CLOUD_SCORES) return;
    loading = true;
    lastAttempt = Date.now();
    try {
      const next = await window.CUE_LOAD_CLOUD_SCORES();
      if (!next || (!next.maximums && !next.honours)) return;
      const changed = next.checkedAt !== snapshot?.checkedAt || next.maximums?.fetchedAt !== snapshot?.maximums?.fetchedAt;
      snapshot = next;
      if (changed && state.nav === 'records') drawRecords(document.querySelector('main'));
    } catch {
      // Keep the last verified data and its original date.
    } finally {
      loading = false;
    }
  }
  const previousRender = render;
  render = function () { previousRender(); applyRecords(); };
  applyRecords();
  setInterval(() => { if (state.nav === 'records' && !document.hidden) refreshRecords(); }, 5 * 60 * 1000);
})();
