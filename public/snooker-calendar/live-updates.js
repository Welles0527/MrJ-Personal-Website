/* Live WST snapshots work over HTTP and when index.html is opened directly. */
(() => {
  let snapshot = window.CueScoreCache?.merge(window.CUE_LIVE_SCORES, window.CueScoreCache.read()) || window.CUE_LIVE_SCORES || null;
  let staticLoaded = Boolean(window.CUE_LIVE_SCORES);
  let lastPayload = '';
  let loading = false;
  let readFailed = false;
  let usingFallback = true;
  let rankingSnapshot = null;
  let rankingFailed = false;
  // A tab can see a result directly from WST before the next cloud poll.
  // Only time changes witnessed while the tab is open, never the initial load.
  const observedResults = new Map();
  function observeResults(next) {
    if (!lastPayload) return;
    const observedAt = Date.now();
    for (const [id, event] of Object.entries(next.events)) {
      const previous = snapshot?.events?.[id];
      if (!previous || previous === event || previous.source !== event.source) continue;
      const before = new Map(previous.matches.map(match => [match.id, match]));
      for (const match of event.matches) {
        const old = before.get(match.id);
        if (!old || match.status !== 'ended' || old.home !== match.home || old.away !== match.away) {
          observedResults.delete(match.id);
        } else if (['live', 'suspended', 'upcoming'].includes(old.status) && !match.resultConfirmedAt && !match.endedAt) {
          observedResults.set(match.id, observedAt);
        }
      }
    }
  }
  function resultTime(match) {
    if (match.status !== 'ended') return '';
    const end = Date.parse(match.endedAt) || Date.parse(match.completedAt);
    const confirmed = Math.min(Date.parse(match.resultConfirmedAt) || Infinity, observedResults.get(match.id) || Infinity);
    if (Number.isFinite(end)) return `data-match-end="${end}"`;
    return Number.isFinite(confirmed) ? `data-match-confirmed="${confirmed}"` : '';
  }
  function applyRankings(data) {
    if (!data?.rankings?.players?.length) return;
    const fetchedAt = Date.parse(data.rankings.fetchedAt);
    if (!Number.isFinite(fetchedAt) || (rankingSnapshot && fetchedAt < Date.parse(rankingSnapshot.fetchedAt))) return;
    const players = [...data.rankings.players].sort((a, b) => a.rank - b.rank).slice(0, 16);
    if (players.length !== 16 || players.some((row, i) => row.rank !== i + 1 || !row.name || !Number.isFinite(row.amount))) {
      rankingFailed = true;
      return;
    }
    rankingSnapshot = { ...data.rankings, players };
    rankingFailed = Boolean(data.failures?.rankings);
    const canonical = name => Object.keys(playerMeta).find(key => key.replace(/[’]/g, "'") === name.replace(/[’]/g, "'")) ||
      (name === 'Mark J Williams' ? 'Mark Williams' : name);
    const ranked = players.map(row => canonical(row.name));
    for (const name of ranked) {
      const code = assets[name]?.[0];
      if (!playerMeta[name] && countries[code]) playerMeta[name] = [player(name), '', countries[code], code];
    }
    rankingYears[2026] = { label: '最新排名', players: ranked,
      prizes: rankingSnapshot.players.map(row => '£' + row.amount.toLocaleString('en-GB')) };
  }
  const originalPlayersView = playersView;
  playersView = () => {
    const html = originalPlayersView().replace('</section>', '<p class="info-note"><a href="./assets/portraits/credits.html" target="_blank" rel="noopener">头像来源与授权 ↗</a></p></section>');
    if (state.rankingYear !== 2026) return html;
    return html.replace(/按 WPBSA 最新奖金排名；同步日期 [^<]+/,
      rankingSnapshot ? `WST Official 官方排名 · 最后成功同步 ${escape(time(rankingSnapshot.fetchedAt, true))}（北京时间）` : '历史缓存 · 尚未成功同步 WST 官方排名')
      .replace('当前奖金与名次来自 WPBSA 最新榜单。', '名次与奖金按 WST Official 官方世界排名更新。');
  };
  const labels = { upcoming: '待赛', live: '正在进行', ended: '已结束',
    postponed: '延期', suspended: '暂停', cancelled: '取消' };
  const escape = value => String(value ?? '').replace(/[&<>"']/g,
    ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
  const time = (value, withYear = false) => new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: withYear ? 'numeric' : undefined,
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value));
  const names = { "Ronnie O'Sullivan": '罗尼·奥沙利文', 'Mark Williams': '马克·威廉姆斯',
    'Fan Zhengyi': '范争一', 'Liu Hongyu': '刘宏宇', 'Huang Jiahao': '黄佳浩',
    'Jiang Jun': '江俊', 'Scott Donaldson': '斯科特·唐纳森', 'Liam Davies': '利亚姆·戴维斯',
    'Oliver Lines': '奥利弗·莱恩斯', 'David Grace': '大卫·格雷斯', 'Liam Highfield': '利亚姆·海菲尔德',
    'Michael Holt': '迈克尔·霍尔特', 'Ricky Walden': '里奇·沃顿', 'Andrew Higginson': '安德鲁·希金森',
    'Jimmy Robertson': '吉米·罗伯逊', 'Zak Surety': '扎克·舒尔蒂', 'Pang Junxu': '庞俊旭',
    'Jamie Clarke': '杰米·克拉克', 'Marco Fu': '傅家俊', 'Sam Craigie': '山姆·克雷吉',
    'Ben Mertens': '本·默滕斯', 'Chen Qien': '陈祺恩', 'Wang Xinzhong': '王信忠',
    'Dong Zihao': '董子豪', 'Su Jinxiong': '苏锦雄', 'Ali Carter': '阿里·卡特',
    'David Gilbert': '大卫·吉尔伯特', 'Elliot Slessor': '埃利奥特·斯莱瑟',
    'Gary Wilson': '加里·威尔逊', 'Hossein Vafaei': '侯赛因·瓦菲',
    'Jackson Page': '杰克逊·佩奇', 'Stephen Maguire': '斯蒂芬·马奎尔',
    'Stuart Bingham': '斯图尔特·宾汉姆', 'Thepchaiya Un-Nooh': '塔猜亚·乌诺',
    'Xu Si': '徐思', 'Yuan Sijun': '袁思俊', 'Gong Chenzhi': '龚晨智',
    'Zhou Yuelong': '周跃龙', "Joe O'Connor": '乔·奥康纳', 'Mark J Williams': '马克·威廉姆斯',
    'Ishpreet Singh Chadha': '伊什普里特·辛格·查达', 'Chang Bingyu': '常冰玉',
    'Aaron Hill': '阿伦·希尔', 'Robbie Williams': '罗比·威廉姆斯',
    'Artemijs Zizins': '阿尔泰米斯·齐津斯', 'Noppon Saengkham': '诺鹏·桑坎姆', 'Dylan Emery': '迪伦·埃默里',
    'Daniel Wells': '丹尼尔·威尔斯', 'Mark Joyce': '马克·乔伊斯', 'Matthew Selt': '马修·塞尔特',
    'Bye': '轮空', 'BYE': '轮空', 'To be decided': '待定',
    'Iulian Boiko': '尤里安·博伊科', 'Lyu Haotian': '吕昊天', 'Long Zehuang': '龙泽煌',
    'Stan Moody': '斯坦·穆迪', 'Winner Semi One': '半决赛一胜者', 'Winner Semi Two': '半决赛二胜者' };
  const player = name => names[name] || playerMeta[name]?.[0] ||
    (/^Winner of Match (\d+)$/i.test(name) ? name.replace(/^Winner of Match (\d+)$/i, '第 $1 场胜者') : name);
  window.CUE_PLAYER_NAME = player;
  const roundName = name => ({ Final: '决赛', 'Semi Finals': '半决赛', 'Semi-finals': '半决赛', 'Semi-Finals': '半决赛',
    'Quarter Finals': '1/4决赛', 'Quarter-finals': '1/4决赛' })[name] ||
    name.replace(/^Round (\d+) \(Held Over\)$/i, '延期资格赛第 $1 轮').replace(/^Round (\d+)$/i, '第 $1 轮');
  // WST tournament player media and country codes for the published Shenzhen draw.
  const assets = {
    'Duane Jones': ['WA', '1d613d40-6fe2-11f1-b7f7-63a631279f9c.png'],
    "Wang Xinbo": ["CN","1cc60eb0-6fe2-11f1-8c35-a19c890e22a2.png"],
    "Jack Lisowski": ["GB","f6af7d40-944e-11ee-af67-657885272a7d.png"],
    "Anthony McGill": ["SC","1d5e3000-6fe2-11f1-a36a-c5a991b02cb1.png"],
    "Aaron Hill": ["IE","1c836060-6fe2-11f1-8c35-a19c890e22a2.png"],
    "Mateusz Baranowski": ["PL","ce36ab40-5261-11f0-ae96-7d412eca461f.png"],
    "Louis Heathcote": ["GB","1cd68970-6fe2-11f1-99da-8bc343e463ff.png"],
    "Matthew Selt": ["GB","a93abdf0-9b8c-11ee-892e-f33498381d67.png"],
    "Joe O'Connor": ["GB","1ca7d850-6fe2-11f1-808c-3b7be438bbf8.png"],
    "Matthew Stevens": ["WA","0b9fe180-9b8f-11ee-a5fd-c901b6d2a739.png"],
    "He Guoqiang": ["CN","1cf200b0-6fe2-11f1-99da-8bc343e463ff.png"],
    "Alfie Burden": ["GB","abdea4c0-9a8f-11ee-a69b-29b77f2b676c.png"],
    "Jamie Jones": ["WA","1d67a5e0-6fe2-11f1-8980-b5cad0377074.png"],
    "Luca Brecel": ["BE","1d63d550-6fe2-11f1-b55b-cf3a17e482d3.png"],
    "Daniel Wells": ["WA","1cda8110-6fe2-11f1-bfb4-b7d1bd16cfb8.png"],
    "Oliver Sykes": ["GB","1ce30c90-6fe2-11f1-937a-95ea892c01ea.png"],
    "Cheung Ka Wai": ["HK","7ce6e5a0-588b-11ef-a176-bf24d2006d98.png"],
    "Yao Pengcheng": ["CN","8f5e9b20-5262-11f0-ae96-7d412eca461f.png"],
    "Martin O'Donnell": ["GB","2dd3fad0-9b75-11ee-8476-6bda6da718a2.png"],
    "Jak Jones": ["WA","7d773ec0-588b-11ef-8896-f9bd1bf1a8a7.png"],
    "Tom Ford": ["GB","ec9e79c0-9f46-11ee-b7d4-9558cdaa2798.png"],
    "Zhang Anda": ["CN","e7c5d2e0-5278-11f0-a4c9-b9b25c5033ab.png"],
    "Liam Pullen": ["GB","1ce97530-6fe2-11f1-9814-b131a3d490dd.png"],
    "Robbie Williams": ["GB","eea5b780-9c3d-11ee-abc3-975d3331cd8f.png"],
    "Chang Bingyu": ["CN","06deb260-5273-11f0-908f-bf8b8c2b8553.png"],
    "Ryan Day": ["WA","45a45420-9acb-11ee-a1c1-b90afa0eafca.png"],
    "Zhou Yuelong": ["CN","1d5a8680-6fe2-11f1-bfb3-8dd882dacc28.png"],
    "Jordan Brown": ["NI","1d581580-6fe2-11f1-9814-b131a3d490dd.png"],
    "Gao Yang": ["CN","874a2a70-5263-11f0-ae96-7d412eca461f.png"],
    "Noppon Saengkham": ["TH","1c57bc80-6fe2-11f1-bfb4-b7d1bd16cfb8.png"],
    "Thanawat Tirapongpaiboon": ["TH","1c90a6d0-6fe2-11f1-bfb3-8dd882dacc28.png"],
    "Michal Szubarczyk": ["PL","4346c730-5262-11f0-ae96-7d412eca461f.png"],
    "Liu Wenwei": ["CN","e2269f60-5262-11f0-ae96-7d412eca461f.png"],
    "Steven Hallworth": ["GB","1ce110c0-6fe2-11f1-8c35-a19c890e22a2.png"],
    "Jimmy White": ["GB","1d5de1e0-6fe2-11f1-a0e6-3d8d1cf6cccd.png"],
    "Mitchell Mann": ["GB","1cafa080-6fe2-11f1-b9de-b3ad8a1f48e9.png"],
    "Sahil Nayyar": ["CA","caed5730-5262-11f0-ae96-7d412eca461f.png"],
    "Ben Woollaston": ["GB","d8ff0b20-9c1a-11ee-a165-1d18635d4dab.png"],
    "Stuart Carrington": ["GB","ba5f3d40-9aa1-11ee-985a-dba00ac0435c.png"],
    "Hammad Miah": ["GB","5c7359d0-9b70-11ee-8947-393ebe620596.png"],
    "Ian Burns": ["GB","3fe4c730-9a90-11ee-962f-256741a0b349.png"],
    "Dylan Emery": ["WA","1cd1ce80-6fe2-11f1-a36a-c5a991b02cb1.png"],
    "Ashley Carty": ["GB","1cd529e0-6fe2-11f1-b5ab-9f9007ededc8.png"],
    "Julien Leclercq": ["BE","1d655bf0-6fe2-11f1-808c-3b7be438bbf8.png"],
    "Ishpreet Singh Chadha": ["IN","1d494870-6fe2-11f1-afe4-574166df348b.png"],
    "Lyu Haotian": ["CN","1cdf8a20-6fe2-11f1-808c-3b7be438bbf8.png"],
    "Ross Muir": ["SC","1ced1eb0-6fe2-11f1-b5ab-9f9007ededc8.png"],
    "Anton Kazakov": ["UA","1ccdd6e0-6fe2-11f1-9814-b131a3d490dd.png"],
    "Mina Awad": ["EG","5f4d7c90-aa08-11f1-a69a-7dbd67bfd943.png"],
    "Long Zehuang": ["CN","93b41670-9c4a-11ee-8ffb-11cca5635d5c.png"],
    "Stan Moody": ["GB","1c94ec90-6fe2-11f1-a36a-c5a991b02cb1.png"],
    "David Lilley": ["GB","beb161a0-9b57-11ee-be2c-5702d76fd04c.png"],
    'Andrew Higginson': ['GB', '39d5b7a0-9b3a-11ee-aad9-bff8f06264c6.png'],
    'Ali Carter': ['GB', 'e812e740-9a9d-11ee-a948-97d7b3f53272.png'],
    'Barry Hawkins': ['GB', 'b45d1ca0-a5da-11f0-84ad-b918c09a48da.png'],
    'Ben Mertens': ['BE', '1d661f40-6fe2-11f1-937a-95ea892c01ea.png'],
    'Chen Qien': ['CN', 'fadb6fb0-ba24-11f1-8a34-e369e0c6d066.png'],
    'Chris Wakelin': ['GB', '52e4a3f0-9c1b-11ee-9064-899b871b5275.png'],
    'David Grace': ['GB', '39a264e0-9b35-11ee-a7e3-d184d37794b5.png'],
    'David Gilbert': ['GB', 'bfe589c0-9b34-11ee-a7e3-d184d37794b5.png'],
    'Ding Junhui': ['CN', '7ba311f0-9b44-11ee-aa3d-53b946c6a0b2.png'],
    'Dong Zihao': ['CN', '20257cc0-ba25-11f1-8a34-e369e0c6d066.png'],
    'Fan Zhengyi': ['CN', '2e2f2a60-9c4a-11ee-8ffb-11cca5635d5c.png'],
    'Elliot Slessor': ['GB', 'a1dde640-5279-11f0-8f00-991a3abcf914.png'],
    'Gary Wilson': ['GB', 'a56442a0-9c1d-11ee-a781-83e0e6ce5afb.png'],
    'Hossein Vafaei': ['IR', '1d5ecc40-6fe2-11f1-8c35-a19c890e22a2.png'],
    'Huang Jiahao': ['CN', '7d5bc780-588b-11ef-8896-f9bd1bf1a8a7.png'],
    'Jamie Clarke': ['WA', '1ce9ea60-6fe2-11f1-a36a-c5a991b02cb1.png'],
    'Jackson Page': ['WA', 'd1fc8b70-9b72-11ee-b9f1-19b656524ab0.png'],
    'Jiang Jun': ['CN', '1cda8110-6fe2-11f1-bda4-db6a5ab2eb1b.png'],
    'Jimmy Robertson': ['GB', '3d0e5c80-9b7e-11ee-b817-916de7e0a6fb.png'],
    'John Higgins': ['SC', '09ede500-9b3d-11ee-aad9-bff8f06264c6.png'],
    'Judd Trump': ['GB', 'b217a330-9b95-11ee-a374-adc81d8d39cb.png'],
    'Kyren Wilson': ['GB', '50d628c0-9c3b-11ee-98cf-47093ad7aceb.png'],
    'Lei Peifan': ['CN', '1ca16fb0-6fe2-11f1-a724-8b5354163df3.png'],
    'Liam Davies': ['WA', '1c727070-6fe2-11f1-99da-8bc343e463ff.png'],
    'Liam Highfield': ['GB', '4c83ec80-5279-11f0-8f00-991a3abcf914.png'],
    'Liu Hongyu': ['CN', 'db751da0-9b3d-11ee-aad9-bff8f06264c6.png'],
    'Marco Fu': ['HK', '1cce4c10-6fe2-11f1-bfb3-8dd882dacc28.png'],
    'Mark Allen': ['NI', '159b2430-9a89-11ee-8ed5-578a471e1018.png'],
    'Mark Selby': ['GB', '2ac033b0-9b8c-11ee-8797-bd4329db509d.png'],
    'Mark Williams': ['WA', '7d81c610-588b-11ef-83f7-ad4e8d8af51e.png'],
    'Michael Holt': ['GB', '7d7bf9b0-588b-11ef-a176-bf24d2006d98.png'],
    'Neil Robertson': ['AU', 'bc92b5a0-9b7e-11ee-b817-916de7e0a6fb.png'],
    'Oliver Lines': ['GB', '1c6fb150-6fe2-11f1-9a07-21b596e7208f.png'],
    'Pang Junxu': ['CN', 'f393b130-9b47-11ee-a4af-d7e956654f38.png'],
    'Ricky Walden': ['GB', '2cf4e890-9c3d-11ee-9a03-49b3ea556755.png'],
    "Ronnie O'Sullivan": ['GB', '465528d0-9f45-11ee-891e-cf1c675ba461.png'],
    'Sam Craigie': ['GB', '1cf227c0-6fe2-11f1-9a07-21b596e7208f.png'],
    'Scott Donaldson': ['SC', 'd08ffd00-9acb-11ee-9da0-dde814e11c3f.png'],
    'Shaun Murphy': ['GB', '77b40e90-9b72-11ee-b325-2f54be7c63b2.png'],
    'Stephen Maguire': ['SC', '55c0b120-9b73-11ee-b325-2f54be7c63b2.png'],
    'Stuart Bingham': ['GB', '1d6bc490-6fe2-11f1-99da-8bc343e463ff.png'],
    'Si Jiahui': ['CN', '62367230-9b48-11ee-a4af-d7e956654f38.png'],
    'Su Jinxiong': ['HK', '031027b0-ba26-11f1-831d-c92aa215b839.png'],
    'Thepchaiya Un-Nooh': ['TH', '1c75cbd0-6fe2-11f1-b5ab-9f9007ededc8.png'],
    'Wang Xinzhong': ['CN', 'd8c98330-ba24-11f1-8a34-e369e0c6d066.png'],
    'Wu Yize': ['CN', '45f6a1e0-97a3-11f0-9ee5-ebebddd14d97.png'],
    'Xiao Guodong': ['CN', '039372a0-9b39-11ee-aad9-bff8f06264c6.png'],
    'Xu Si': ['CN', 'c0471610-5279-11f0-8f00-991a3abcf914.png'],
    'Yuan Sijun': ['CN', 'a55adcf0-9b92-11ee-b954-634314c3497d.png'],
    'Zak Surety': ['GB', '824996f0-9b94-11ee-a374-adc81d8d39cb.png'],
    'Zhao Xintong': ['CN', 'fc783740-a782-11f1-a13e-1feadb360b9d.png'],
    // Additional WST ranking player portraits verified on 2026-10-20.
    'Mark J Williams': ['WA', '7d81c610-588b-11ef-83f7-ad4e8d8af51e.png'],
    'Chen Ruifu': ['CN', 'ce8fca10-673a-11f1-8a78-bbe01df6e920.png'],
    'Florian Nüßle': ['AT', '0d0f3b20-5262-11f0-ae96-7d412eca461f.png'],
    'T Tirapongpaiboon': ['TH', '1c90a6d0-6fe2-11f1-bfb3-8dd882dacc28.png'],
    'Ng On Yee': ['HK', '789c7990-1783-11ef-a681-3789170a2be7.png'],
    "Chen Qi'en": ['CN', 'fadb6fb0-ba24-11f1-8a34-e369e0c6d066.png'],
    "Iulian Boiko": ["UA", "1d6b4f60-6fe2-11f1-b58a-0576a621437e.png"],
    "Lan Yuhao": ["CN", "3003ca00-5263-11f0-ae96-7d412eca461f.png"],
    "Xu Yichen": ["CN", "1926d2a0-5263-11f0-ae96-7d412eca461f.png"],
    "Zhao Hanyang": ["CN", "271e5fa0-5262-11f0-ae96-7d412eca461f.png"],
    "Reanne Evans": ["GB", "ad3759e0-9b32-11ee-855d-cf546c59ad6f.png"],
    "Artemijs Zizins": ["LV", "60a571c0-54af-11ef-91cc-175510f02f1d.png"],
    "Liam Graham": ["SC", "1c541300-6fe2-11f1-bda4-db6a5ab2eb1b.png"],
    "Leone Crowley": ["IE", "ee7bc700-5261-11f0-ae96-7d412eca461f.png"],
    "Florian Nuessle": ["AT", "0d0f3b20-5262-11f0-ae96-7d412eca461f.png"],
    "Gong Chenzhi": ["CN", "7b816230-588b-11ef-a176-bf24d2006d98.png"],
    "Chatchapong Nasa": ["TH", "77d9cb00-5262-11f0-ae96-7d412eca461f.png"],
    "Oliver Brown": ["GB", "18b75db0-9a9c-11ee-9dce-93268ed1b22b.png"],
    "Luo Zetao": ["CN", "1cafc790-6fe2-11f1-a0e6-3d8d1cf6cccd.png"],
    "Connor Benzey": ["GB", "055e6c40-5279-11f0-8f00-991a3abcf914.png"],
    "Alexander Ursenbacher": ["CH", "dc55b790-9c17-11ee-b3fa-1b04c72eaa23.png"],
    "Antoni Kowalski": ["PL", "1cec5b60-6fe2-11f1-bfb3-8dd882dacc28.png"],
    "Ashley Hugill": ["GB", "e8f489e0-9b3b-11ee-aad9-bff8f06264c6.png"],
    "Fergal Quinn": ["NI", "1ce99c40-6fe2-11f1-a0e6-3d8d1cf6cccd.png"],
    "Mahmoud El Hareedy": ["EG", "1cea1170-6fe2-11f1-aaaa-111cb6f9b444.png"],
    "Deng Haohui": ["CN", "1d5a5f70-6fe2-11f1-b9de-b3ad8a1f48e9.png"],
    "Onyee Ng": ["HK", "789c7990-1783-11ef-a681-3789170a2be7.png"],
    "Phil O'Kane": ["GB", "1d4f14d0-6fe2-11f1-a215-fb95e9d70aed.png"],
    "Sean O'Sullivan": ["GB", "1cac1e10-6fe2-11f1-937a-95ea892c01ea.png"],
    "Craig Steadman": ["GB", "0ee090d0-5725-11f0-b501-eb58ea65a694.png"],
    "Liu Yang": ["CN", "1cd68970-6fe2-11f1-9a07-21b596e7208f.png"],
    "Bai Yulu": ["CN", "7af59cf0-588b-11ef-8896-f9bd1bf1a8a7.png"],
    "Michael Larkov": ["UA", "1cf227c0-6fe2-11f1-b9de-b3ad8a1f48e9.png"],
    "Panchaya Channoi": ["TH", "1c7c0d60-6fe2-11f1-9814-b131a3d490dd.png"],
    "Paul Norris": ["GB", "1cdb1d50-6fe2-11f1-a724-8b5354163df3.png"],
    "Igor Figueiredo": ["BR", "b6e3e9a0-a012-11ef-abb3-3319866460c6.png"],
    "Mark Joyce": ["GB", "717c0300-9b47-11ee-a4af-d7e956654f38.png"],
    "Ruifu Chen": ["CN", "ce8fca10-673a-11f1-8a78-bbe01df6e920.png"],
    "Dean Young": ["SC", "005f2d80-9c48-11ee-b62b-192888a9bf24.png"],
    "Joshua Thomond": ["GB", "1d57a050-6fe2-11f1-b5ab-9f9007ededc8.png"],
    "Daniel Womersley": ["GB", "1d60c810-6fe2-11f1-aaaa-111cb6f9b444.png"],
    "Ryan Thomerson": ["AU", "809ee240-9b96-11ee-a374-adc81d8d39cb.png"],
    "Peter Lines": ["GB", "73f35550-f580-11ee-b428-97d1c41dce1f.png"],
    "Robert Milkins": ["GB", "e8131070-9b70-11ee-915b-9df84a982bbd.png"],
    "Simon Blackwell": ["GB", "03a1ea30-28d6-11ef-8f62-15886a5e61b0.png"],
    "Haydon Pinhey": ["GB", "7cffebe0-588b-11ef-8896-f9bd1bf1a8a7.png"],
    "Jamie O'Neill": ["GB", "f9492840-57be-11f1-9491-a729e2a30506.png"],
    "George Pragnell": ["GB", "1d56dd00-6fe2-11f1-9a07-21b596e7208f.png"],
    "Allan Taylor": ["GB", "17d60b40-9b95-11ee-b2a6-33360e91f939.png"],
    "Patrick Whelan": ["GB", "1d4e7890-6fe2-11f1-99da-8bc343e463ff.png"],
  };
  // Rankings and event entrants share the verified WST portraits; preserve the
  // selected photos already used by the page and supplement historical players.
  for (const [name, [, image]] of Object.entries(assets)) {
    if (image) playerPhotos[name] ||= `https://images.gc.wstservices.co.uk/600x600/${image}`;
  }
  Object.assign(playerPhotos, {
    'Stephen Hendry': './stephen-hendry-seniors.jpg',
    'Graeme Dott': './assets/portraits/graeme-dott.jpg',
    'Mark King': './assets/portraits/mark-king.jpg',
    'Liang Wenbo': './assets/portraits/liang-wenbo.jpg',
    'Peter Ebdon': './assets/portraits/peter-ebdon.jpg',
    'Jamie Cope': './assets/portraits/jamie-cope.jpg',
    'Stephen Lee': './assets/portraits/stephen-lee.jpg',
    'Martin Gould': './assets/portraits/martin-gould.jpg',
    'Mark Davis': './assets/portraits/mark-davis.jpg',
    'Joe Perry': './assets/portraits/joe-perry.jpg',
    'Yan Bingtao': './assets/portraits/yan-bingtao.jpg',
  });
  const photoKey = name => String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
  const photosByName = new Map(Object.entries(playerPhotos).map(([name, url]) => [photoKey(name), url]));
  window.CUE_PLAYER_PHOTO = name => photosByName.get(photoKey(name === 'Mark J Williams' ? 'Mark Williams' : name));
  applyOfficialPlayerPhotos();
  const countries = { CN: '中国', GB: '英格兰', NI: '北爱尔兰', SC: '苏格兰',
    WA: '威尔士', AU: '澳大利亚', BE: '比利时', HK: '中国香港', IR: '伊朗', TH: '泰国' };
  applyRankings(snapshot);
  const dateParts = value => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai',
      month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
      .formatToParts(new Date(value)).map(part => [part.type, part.value]));
    return { clock: `${parts.hour}:${parts.minute}`, date: `${parts.month}月${parts.day}日 ${parts.weekday}` };
  };
  const isPlaceholder = name => /^(Wildcard|Qualifier|Winner of Match|To be decided)/i.test(name) ||
    /^(?:Winner Semi (One|Two)|Group (Winner|Runner Up|Third Place|Fourth Place))$/i.test(name);
  const completedEliminationLoser = (eventId, match) => {
    if (match.status !== 'ended' || match.homeScore == null || match.awayScore == null) return;
    const round = match.round || '';
    // Champion of Champions groups are knockout mini-brackets, including the opening matches.
    const groupKnockout = eventId === 'champions' && /^Group (?:Semi[- ]?Finals?|Finals?)$/i.test(round);
    if (!groupKnockout && /group|round robin|league stage/i.test(round)) return;
    const home = Number(match.homeScore);
    const away = Number(match.awayScore);
    if (Number.isFinite(home) && Number.isFinite(away) && home !== away) return home < away ? match.home : match.away;
  };
  const portrait = name => {
    const photo = window.CUE_PLAYER_PHOTO(name);
    const fallback = isPlaceholder(name) ? '球员待定' : '暂无官方照片';
    return `<span class="match-portrait"><img src="${escape(photo || './player-placeholder.svg')}" alt="${escape(photo ? player(name) + '的头像' : fallback)}" title="${escape(photo ? player(name) : fallback)}" loading="lazy" referrerpolicy="no-referrer"></span>`;
  };
  window.CUE_GET_EVENT_PLAYERS = id => {
    const matches = snapshot?.events?.[id]?.matches || [];
    const entrants = new Map();
    matches.forEach(match => [match.home, match.away].forEach(name => {
      if (!name || isPlaceholder(name)) return;
      if (!entrants.has(photoKey(name))) entrants.set(photoKey(name), { name: player(name), en: name,
        countryCode: assets[name]?.[0] || playerMeta[name]?.[3] || '',
        photo: window.CUE_PLAYER_PHOTO(name) || './player-placeholder.svg',
        eliminated: false });
    }));
    matches.forEach(match => {
      const loser = completedEliminationLoser(id, match);
      const entrant = entrants.get(photoKey(loser));
      if (entrant) entrant.eliminated = true;
    });
    return [...entrants.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  };
  const entrant = (name, side, eliminated = false) => {
    const code = assets[name]?.[0] || playerMeta[name]?.[3];
    const country = countries[code];
    const flag = code === 'GB' ? '<svg viewBox="0 0 30 20"><rect width="30" height="20" fill="#fff"/><path d="M13 0h4v20h-4zM0 8h30v4H0z" fill="#ce1124"/></svg>' :
      code === 'IR' ? '<svg viewBox="0 0 30 20" role="img" aria-label="伊朗国旗"><rect width="30" height="6.67" fill="#239f40"/><rect y="6.67" width="30" height="6.66" fill="#fff"/><rect y="13.33" width="30" height="6.67" fill="#da0000"/><path d="M13 8l2 1 2-1-1 2 1 2-2-1-2 1 1-2z" fill="#da0000"/></svg>' :
      code === 'TH' ? '<svg viewBox="0 0 30 20"><rect width="30" height="20" fill="#ed1c24"/><rect y="3.3" width="30" height="13.4" fill="#fff"/><rect y="6.7" width="30" height="6.6" fill="#241d4f"/></svg>' : country ?
        flagIcon(code, country).replace(/^<span[^>]*>|<\/span>$/g, '').replace('<svg ', '<svg aria-hidden="true" ') : '';
    return `<div class="match-entrant match-entrant-${side}"><div class="match-name">
      <span data-bracket-player>${escape(player(name))}</span><span class="match-flag" role="img" aria-label="${escape(country || '')}国旗">${flag}</span></div>
      <div class="match-portrait-wrap">${portrait(name)}${eliminated ? '<span class="match-eliminated">淘汰</span>' : ''}</div></div>`;
  };
  const stale = event => readFailed || (event.status !== 'ended' && Date.now() - Date.parse(event.fetchedAt) >
    Math.max(12 * 60 * 1000, (snapshot?.intervalMs || 5 * 60 * 1000) * 2.5)) ||
    snapshot?.failures?.[event.id] || snapshot?.failures?.source;

  const previousFiltered = filtered;
  filtered = () => {
    const eventsToShow = previousFiltered();
    if (state.nav !== 'results') return eventsToShow;
    const latestPlayedAt = event => {
      const played = (snapshot?.events?.[event.id]?.matches || [])
        .filter(match => ['ended', 'live', 'suspended'].includes(match.status))
        .map(match => Date.parse(match.startsAt)).filter(Number.isFinite);
      if (played.length) return Math.max(...played);
      const eventEnd = Date.parse(`${event.end}T23:59:59+08:00`);
      return Number.isFinite(eventEnd) ? Math.min(eventEnd, Date.now()) : 0;
    };
    return eventsToShow.sort((a, b) => latestPlayedAt(b) - latestPlayedAt(a));
  };

  const previousStatus = status;
  status = event => {
    const calendarStatus = previousStatus(event);
    if (calendarStatus === 'ended') return 'ended';
    const record = snapshot?.events?.[event.id];
    if (!record?.matches?.length) return calendarStatus;
    const fetchedAt = Date.parse(record?.fetchedAt);
    if (!Number.isFinite(fetchedAt) || Date.now() - fetchedAt > 30 * 60000) return calendarStatus;
    return ['upcoming', 'live', 'ended'].includes(record.status) ? record.status : calendarStatus;
  };
  const previousBracket = inlineBracket;
  state.matchBracketByEvent ||= Object.create(null);
  const drawInfo = (event, data) => window.CueDrawModel?.inspect({ ...data, name: data?.name || event.en || event.name });
  const confirmedMatches = (event, data) => {
    const matches = [...data.matches];
    // These notices explain matches omitted by the WST JSON feed. Official
    // match records take precedence; no played score or start time is inferred.
    const notices = [
      ['shenzhen','07497d0d-1558-408c-82d8-2c42f2876007',29,'Round 3','Judd Trump','Anthony McGill',41,'2026/september/28/anthony-mcgill-withdraws-from-shenzhen-open/'],
      ['wuhan','0758eb91-be60-43f8-9bf4-559827f30603',22,'Round 3','Chris Wakelin','Steven Hallworth',37,'2026/august/21/higgins-and-hallworth-withdraw-from-wuhan-open/'],
      ['english','ae0e624d-9475-491f-9219-70b5d0f4e13a',30,'Round 1','Liam Davies',"Ronnie O'Sullivan",47,'2026/july/30/o-sullivan-pulls-out-of-betvictor-english-open/'],
    ];
    for (const [id, tournament, number, round, winner, loser, parent, notice] of notices) {
      if (event.id !== id || data.source !== `https://www.wst.tv/matches/${tournament}` || matches.some(match => match.number === number) ||
          !matches.some(match => match.number === parent && [match.home, match.away].includes(winner))) continue;
      matches.push({ id: `confirmed-walkover:${tournament}:${number}`, number, round, home: winner, away: loser,
        status: 'ended', homeScore: null, awayScore: null, walkoverWinner: winner, source: `https://www.wst.tv/news/${notice}` });
    }
    return { ...data, matches };
  };
  const showDraw = (id, info) => state.matchBracketByEvent[id] ?? (state.nav !== 'schedule' && !info.hasGroups);
  const drawFilters = new Map();
  function filterDraw(id, layout) {
    const { rounds, slots, links, count } = layout;
    const times = new Map();
    for (const match of slots.flat()) {
      if (match?.id && !match.drawPlaceholder && Number.isFinite(Date.parse(match.startsAt))) {
        times.set(match, new Date(Date.parse(match.startsAt) + 8 * 3600000).toISOString().slice(0, 16));
      }
    }
    const dates = [...new Set([...times.values()].map(value => value.slice(0, 10)))].sort();
    const today = dates.length && dates.includes(TODAY) ? TODAY : '';
    const saved = drawFilters.get(id) || { day: today };
    const day = dates.includes(saved.day) ? saved.day : '';
    const clocks = [...new Set([...times.values()].filter(value => value.startsWith(day)).map(value => value.slice(11)))].sort();
    const clock = clocks.includes(saved.clock) ? saved.clock : '';
    const options = (key, values, selected, reset) => ['', ...values].map(value =>
      `<button type="button" data-draw-filter="${key}" value="${value}" aria-pressed="${value === selected}">${value ? key === 'day' ? (value === today ? '今天 ' : '') + value.slice(5).replace('-', '/') : value : reset}</button>`).join('');
    const filters = dates.length ? `<div class="draw-filters" aria-label="按北京时间筛选对阵">
      <div>${options('day', dates, day, '全部日期')}</div>
      <div>${options('clock', clocks, clock, '全部时段')}</div></div>` : '';
    const columns = rounds.map((_, round) => ({
      round, rows: slots[round].map((match, slot) => ({ match, slot, y: bracketCenter(round, slot), children: [] })),
    }));
    if (!day && !clock) return { filters, columns, count };

    // Include one step on either side of a hit, using the original draw slots.
    const hits = new Set();
    for (const column of columns) for (const row of column.rows) {
      const time = times.get(row.match);
      if (time && time.startsWith(day) && (!clock || time.slice(11) === clock)) hits.add(row);
    }
    const keep = new Set(hits);
    const edges = links.map(({ round, slot, side }) => ({
      child: columns[round].rows[slot * 2 + side],
      parent: columns[round + 1].rows[slot],
    }));
    for (const { child, parent } of edges) {
      if (hits.has(child) || hits.has(parent)) {
        keep.add(child);
        keep.add(parent);
      }
    }
    const visible = columns.map(({ round, rows }) => ({ round, rows: rows.filter(row => keep.has(row)) }))
      .filter(column => column.rows.length);
    visible.forEach((column, index) => column.rows.forEach(row => {
      row.column = index;
      row.hit = hits.has(row);
    }));
    const connections = edges.filter(({ child, parent }) => keep.has(child) && keep.has(parent));
    for (const { child, parent } of connections) {
      parent.children.push(child);
      child.parent = parent;
    }
    let leaves = 0;
    const place = row => {
      row.y = row.children.length ? row.children.map(place).reduce((sum, y) => sum + y, 0) / row.children.length :
        bracketCenter(0, leaves++);
      return row.y;
    };
    // Separate branches may end in different rounds. Keep their original top-to-bottom order.
    [...keep].filter(row => !row.parent).sort((a, b) => a.y - b.y).forEach(place);
    return { filters, columns: visible, edges: connections, count: leaves, selection: day + '|' + clock };
  }
  const draw = (event, data) => {
    const layout = window.CueDrawModel?.layout(confirmedMatches(event, data));
    if (!layout) return previousBracket(event);
    const { filters, columns, edges, count, selection } = filterDraw(event.id, layout);
    const line = (round, from, to) => {
      const x = round * 228 + 190, middle = x + 19, next = (round + 1) * 228;
      return `M ${x} ${from} H ${middle} V ${to} H ${next}`;
    };
    const paths = edges ? edges.map(({ child, parent }) => line(child.column, child.y, parent.y)) :
      layout.links.map(({ round, slot, side }) => line(round, bracketCenter(round, slot * 2 + side), bracketCenter(round + 1, slot)));
    const width = (columns.length - 1) * 228 + 190, height = count * 76;
    // Fit two filtered rounds on narrow screens. Scale the horizontal coordinates, not the text.
    const compact = edges && columns.length > 1;
    const pairWidth = 228 + 190;
    const stageWidth = compact ? `calc(${width / pairWidth} * clamp(318px, 100%, ${pairWidth}px))` : `${width}px`;
    const roundStyle = index => compact ? `left:${index * 228 / width * 100}%;width:${190 / width * 100}%` : `left:${index * 228}px`;
    const card = (match, related) => {
      if (!match) return '<article class="bracket-match bracket-missing"><span>对阵待公布</span></article>';
      if (match.directEntry) return `<article class="bracket-match bracket-missing"><span>${escape(player(match.entrant))}</span><span>首轮轮空 · 直接进入下一轮</span></article>`;
      if (match.missing) {
        const knownPlayer = !/^Winner\b|^To be decided$/i.test(match.entrant || '');
        return `<article class="bracket-match bracket-missing" data-missing-result><span>${escape(player(match.entrant))}${knownPlayer ? ' · 已晋级' : ''}</span><span>${knownPlayer ? '官方未列出上轮比赛记录' : '上一轮赛果待官方补全'}</span></article>`;
      }
      const scored = ['ended', 'live', 'suspended'].includes(match.status);
      const winner = match.walkoverWinner || (match.status === 'ended' && match.homeScore !== match.awayScore ?
        Number(match.homeScore) > Number(match.awayScore) ? match.home : match.away : '');
      const startTime = related ? ' · 关联场' : match.status === 'upcoming' && !match.drawPlaceholder ? Number.isFinite(Date.parse(match.startsAt)) ?
        ` · <time datetime="${escape(match.startsAt)}" title="北京时间">${escape(time(match.startsAt))}</time>` : ' · 时间待公布' : '';
      const walkover = match.advancementReason === 'bye' ? ' · 轮空' : match.walkoverWinner ? ` · <a href="${escape(match.source)}" target="_blank" rel="noopener">退赛公告 ↗</a>` : '';
      return `<article class="bracket-match" data-live-match="${escape(match.id || '')}"><small>第 ${escape(match.number || '—')} 场${startTime}${match.status === 'live' ? ' · 进行中' : ''}${walkover}</small>${[
        [match.home, match.homeScore], [match.away, match.awayScore],
      ].map(([name, score]) => `<div class="bracket-player ${name === winner ? 'won' : ''}"><span>${escape(player(name))}</span><b>${match.walkoverWinner ? name === winner ? '晋级' : match.advancementReason === 'bye' ? '轮空' : '退赛' : scored ? escape(score ?? '—') : '—'}</b></div>`).join('')}</article>`;
    };
    return `<section class="inline-bracket" data-inline-event-id="${escape(event.id)}" style="--event-color:${color(event)}"><div class="inline-bracket-heading"><strong>赛事对阵</strong><button type="button" data-match-bracket="${escape(event.id)}">返回比赛明细</button></div>${filters}<div class="bracket-scroll"${selection ? ` data-draw-key="${escape(event.id)}|${selection}"` : ''}><div class="bracket-stage${edges ? ' draw-filtered' : ''}" style="width:${stageWidth};height:${height + 32}px"><svg class="bracket-lines" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true"><path d="${paths.join(' ')}"/></svg>${columns.map(({round, rows}, index) => `<section class="bracket-round" style="${roundStyle(index)}"><h4>${escape(roundName(layout.labels[round]))}</h4>${rows.map(({ match, y, hit }) => `<div class="bracket-slot"${hit ? ' data-draw-hit' : ''} style="top:${y}px">${card(match, hit === false)}</div>`).join('')}</section>`).join('')}</div></div><p class="bracket-note">${layout.completeTree ? '' : '仅展示官方已公布轮次 · '}对阵与比分随官方数据自动更新 · 同步于 ${escape(time(data.fetchedAt))}（北京时间）${snapshot?.failures?.[event.id] ? ' · 官方数据暂不完整，保留上次对阵并重试' : ''}</p></section>`;
  };
  inlineBracket = event => {
    const stored = snapshot?.events?.[event.id];
    const data = stored ? confirmedMatches(event, stored) : stored;
    const resultsPage = state.nav === 'results';
    const info = drawInfo(event, data);
    const drawAvailable = info?.state === 'ready';
    const champions = event.id === 'champions';
    if (drawAvailable && showDraw(event.id, info)) return draw(event, data);
    if (!data?.matches?.length) {
      if (!resultsPage) return previousBracket(event);
      const rows = (event.result?.length ? event.result : event.matches || []).map((row, index) => ({ row, index })).filter(({ row }) =>
        /^\d+\s*[–—:-]\s*\d+$/.test(String(row[2])) || row[2] === '胜');
      const timestamp = label => {
        const date = String(label).match(/(\d{1,2})月(\d{1,2})日/);
        return date ? Date.parse(`${event.start.slice(0, 4)}-${String(date[1]).padStart(2, '0')}-${String(date[2]).padStart(2, '0')}T23:59:00+08:00`) : 0;
      };
      rows.sort((a, b) => timestamp(b.row[0]) - timestamp(a.row[0]) ||
        (Number(b.row[0].match(/第\s*(\d+)\s*场/)?.[1]) || b.index) -
        (Number(a.row[0].match(/第\s*(\d+)\s*场/)?.[1]) || a.index));
      const content = rows.length ? rows.map(({ row }) => {
        const score = String(row[2]).match(/^(\d+)\s*[–—:-]\s*(\d+)$/);
        const winner = score ? Number(score[1]) > Number(score[2]) ? row[1] : Number(score[2]) > Number(score[1]) ? row[3] : '' : row[2] === '胜' ? row[1] : '';
        const date = String(row[0]).match(/(\d{1,2})月(\d{1,2})日/);
        const dateValue = date ? `${event.start.slice(0, 4)}-${String(date[1]).padStart(2, '0')}-${String(date[2]).padStart(2, '0')}` : '';
        const round = String(row[0]).split('·').pop().trim();
        const number = String(row[0]).match(/第\s*(\d+)\s*场/)?.[1];
        const home = entrant(row[1], 'home').replace('data-bracket-player>', winner === row[1] ? 'data-bracket-player class="bracket-winner">' : 'data-bracket-player>');
        const away = entrant(row[3], 'away').replace('data-bracket-player>', winner === row[3] ? 'data-bracket-player class="bracket-winner">' : 'data-bracket-player>');
        return `<article class="inline-bracket-match match-fixture" data-match-status="ended" data-match-date="${dateValue}" data-match-search="${escape(`${row[1]} ${player(row[1])} ${row[3]} ${player(row[3])}`)}" data-score="${escape(row[2])}"><div class="match-when"><strong>${date ? `${date[1]}月${date[2]}日` : '已结束'}</strong><span>${escape(round)}</span><small>${number ? `第 ${number} 场` : ''}</small></div><div class="match-pair">${home}<div class="match-score"><span>比分</span><div><b>${score?.[1] || escape(row[2])}</b><i aria-hidden="true"></i><b>${score?.[2] || '—'}</b></div></div>${away}</div></article>`;
      }).join('') :
        '<p class="inline-bracket-empty">暂无已确认的已赛场次。</p>';
      return `<section class="inline-bracket live-results-list" style="--event-color:${color(event)}" aria-label="${escape(event.name)}赛果"><div class="inline-bracket-heading"><strong>最新赛果 · 时间倒序</strong><button type="button" data-inline-close="${escape(event.id)}" aria-label="收起赛果">收起 ×</button></div><div class="inline-bracket-rounds live-score-rounds"><section class="inline-bracket-round"><h4>比赛结果 <span>· ${rows.length} 场</span></h4>${content}</section></div></section>`;
    }
    const now = Date.now();
    const localDay = value => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai',
      year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));
    const today = localDay(now);
    const fullList = status(event) === 'ended';
    const earlier = resultsPage || fullList ? [] : data.matches.filter(match => match.status === 'ended' && match.startsAt && localDay(match.startsAt) < today);
    const current = resultsPage || fullList ? [...data.matches]
      .sort((a, b) => (Date.parse(b.startsAt) || 0) - (Date.parse(a.startsAt) || 0)) :
      data.matches.filter(match => !earlier.includes(match));
    const knockoutEvent = data.matches.some(match => /^Round ([3-9]|[1-9]\d+)(?:\b|$)|Quarter|Semi|Final/i.test(match.round || ''));
    const knockout = !resultsPage && !fullList && knockoutEvent;
    const eliminatedPlayers = new Set();
    if (knockoutEvent || event.id === 'champions') {
      const activePlayers = new Set(data.matches.filter(match => !['ended', 'cancelled', 'abandoned'].includes(match.status))
        .flatMap(match => [match.home, match.away]).filter(Boolean).map(photoKey));
      data.matches.forEach(match => {
        const loser = completedEliminationLoser(event.id, match);
        if (loser && !activePlayers.has(photoKey(loser))) eliminatedPlayers.add(loser);
      });
    }
    const soon = match => match.status === 'upcoming' && Date.parse(match.startsAt) >= now &&
      Date.parse(match.startsAt) <= now + 48 * 60 * 60 * 1000;
    const matchFilterStatus = match => match.status === 'ended' ? 'ended' :
      ['live', 'suspended'].includes(match.status) ? 'live' : soon(match) ? 'upcoming' : 'later';
    const finished = current.filter(match => match.status === 'ended');
    const active = current.filter(match => !['ended', 'upcoming'].includes(match.status));
    const groups = resultsPage || fullList ? [
      { title: '全部已公布对阵 · 按时间倒序', matches: current },
    ] : [
      { title: '今日已结束与进行中', matches: [...finished, ...active] },
      { title: '即将开始（未来48小时）', matches: current.filter(soon) },
    ];
    const later = resultsPage || fullList || knockout ? [] : current.filter(match => match.status === 'upcoming' && !soon(match));
    const matchRow = match => {
      const when = match.startsAt ? dateParts(match.startsAt) : null;
      const live = match.status === 'live';
      const inProgress = ['live', 'suspended'].includes(match.status);
      const scored = ['ended', 'live', 'suspended'].includes(match.status);
      const homeScore = !scored || match.homeScore == null ? '–' : match.homeScore;
      const awayScore = !scored || match.awayScore == null ? '–' : match.awayScore;
      const searchNames = `${match.home} ${player(match.home)} ${match.away} ${player(match.away)}`;
      return `<article class="inline-bracket-match match-fixture ${inProgress ? 'match-live' : ''}" data-live-match="${escape(match.id)}" ${resultTime(match)}
        data-match-status="${escape(match.status)}" data-match-filter-status="${matchFilterStatus(match)}"
        data-match-date="${match.startsAt ? localDay(match.startsAt) : ''}" data-match-search="${escape(searchNames)}" data-score="${homeScore}–${awayScore}">
        <div class="match-when"><strong>${when ? escape(when.clock) : '待定'}</strong>
          <span>${when ? escape(when.date) : '时间待公布'}</span><small>第 ${escape(match.number || '—')} 场</small>
          ${live ? '<b class="match-live-indicator">● 正在直播</b>' : !['ended', 'upcoming'].includes(match.status) ?
            `<b class="match-live-indicator">◉ ${escape(labels[match.status] || '状态待确认')}</b>` : ''}</div>
        <div class="match-pair">${entrant(match.home, 'home', eliminatedPlayers.has(match.home))}
          <div class="match-score"><span>${inProgress ? '局数' : '比分'}</span><div><b>${homeScore}</b><i aria-hidden="true"></i><b>${awayScore}</b></div>
          ${inProgress ? '<div class="match-points" title="官方比分源暂未提供单局分数"><b>—</b><span>单局得分</span><b>—</b></div>' : ''}</div>${entrant(match.away, 'away', eliminatedPlayers.has(match.away))}</div>
      </article>`;
    };
    const renderGroup = group => {
      const ended = group.matches.filter(match => match.status === 'ended');
      const other = group.matches.filter(match => match.status !== 'ended');
      const rows = group.title === '今日已结束与进行中' && ended.length && other.length ?
        `${ended.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)).map(matchRow).join('')}
         <div class="match-round-divider"><small>实时赛况</small><strong>${escape(roundName(other[0].round))}</strong></div>
         ${other.map(matchRow).join('')}` : group.matches.map(matchRow).join('');
      return `<section class="inline-bracket-round"><h4>${group.title} <span>· ${group.matches.length} 场</span></h4>${rows ||
        '<p class="inline-bracket-empty">暂无对应场次</p>'}</section>`;
    };
    const bracketCard = match => {
      const when = match.startsAt ? dateParts(match.startsAt) : null;
      const scored = ['ended', 'live', 'suspended'].includes(match.status);
      const homeScore = scored && match.homeScore != null ? match.homeScore : '–';
      const awayScore = scored && match.awayScore != null ? match.awayScore : '–';
      const searchNames = `${match.home} ${player(match.home)} ${match.away} ${player(match.away)}`;
      return `<article class="knockout-match" data-live-match="${escape(match.id)}" ${resultTime(match)} data-match-status="${escape(match.status)}" data-match-filter-status="${matchFilterStatus(match)}"
        data-match-date="${match.startsAt ? localDay(match.startsAt) : ''}" data-match-search="${escape(searchNames)}" data-score="${homeScore}–${awayScore}">
        <div class="knockout-match-meta"><span>第 ${escape(match.number || '—')} 场 · ${when ? escape(`${when.date} ${when.clock}`) : '时间待公布'}</span>
        ${match.status === 'ended' ? '' : `<strong>${escape(labels[match.status] || '待确认')}</strong>`}</div>
        <div class="knockout-match-players">${entrant(match.home, 'home', eliminatedPlayers.has(match.home))}
          <div class="knockout-score"><b>${homeScore}</b><span>:</span><b>${awayScore}</b></div>${entrant(match.away, 'away', eliminatedPlayers.has(match.away))}</div></article>`;
    };
    const bracket = () => {
      const rounds = [...new Set(current.map(match => match.round || '待确认轮次'))];
      return `<div class="knockout-chart" aria-label="淘汰赛对阵图">${rounds.map(round => {
        const matches = current.filter(match => (match.round || '待确认轮次') === round)
          .sort((a, b) => (a.number || 0) - (b.number || 0));
        return `<section class="knockout-round"><h4>${escape(roundName(round))}<span> · ${matches.length} 场</span></h4>
          <div class="knockout-round-matches">${matches.map(bracketCard).join('')}</div></section>`;
      }).join('')}</div>`;
    };
    const note = info?.state === 'invalid' ? '官方签表数据暂不完整，正在自动重试' : snapshot?.failures?.[event.id] ?
      '官方数据暂不完整，保留上次对阵并重试' : stale(data) ? '暂未取得最新数据，以下为上次同步记录' : '自动更新中 · 每 5 分钟采集';
    const showAllDates = fullList || champions && drawAvailable && data.matches.every(match =>
      !/^Group\b/i.test(match.round || '') || match.status === 'ended');
    return `<section class="inline-bracket" data-inline-event-id="${escape(event.id)}"${showAllDates ? ' data-default-all-dates' : ''} style="--event-color:${color(event)}" aria-label="${escape(event.name)}对阵信息">
      ${drawAvailable ? `<div class="inline-bracket-heading"><button type="button" data-match-bracket="${escape(event.id)}">${info.hasGroups ? '淘汰赛对阵图' : '对阵图'}</button></div>` : ''}
      ${knockout ? bracket() : `<div class="inline-bracket-rounds live-score-rounds">${groups.map(renderGroup).join('')}</div>
      ${later.length ? `<details class="later-matches"><summary>其他待赛对阵 · ${later.length} 场（不在未来48小时内或时间待确认）</summary>${later.map(matchRow).join('')}</details>` : ''}`}
      ${earlier.length ? `<details class="earlier-matches"><summary>展开当天以前已结束的比赛 · ${earlier.length} 场</summary>
        ${earlier.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)).map(knockout ? bracketCard : matchRow).join('')}</details>` : ''}
      <p class="bracket-note">${note} · 同步于 ${escape(time(data.fetchedAt))}（北京时间）
      <a href="${escape(data.source)}" target="_blank" rel="noopener">WST 官方赛果 ↗</a></p></section>`;
  };

  const synchronizedEvent = event => {
    const winner = snapshot?.events?.[event.id]?.winner;
    if (!winner) return event;
    const photo = playerPhotos[winner] || playerPhotos[winner.replace(/'/g, '’')];
    return { ...event, champion: { ...event.champion, name: player(winner), en: winner,
      photo: photo || (event.champion?.en === winner ? event.champion.photo : ''),
      credit: 'WST 官方赛事结果', creditUrl: snapshot.events[event.id].source } };
  };
  const previousChampionMarkup = championMarkup;
  championMarkup = event => {
    if (status(event) === 'live') return `<a class="dialog-progress-link" href="#results-${escape(event.id)}" data-event-progress="${escape(event.id)}">查看比赛进程 ↗</a>`;
    return previousChampionMarkup(synchronizedEvent(event));
  };
  const previousDetail = showDetail;
  let detailEventId = null;
  showDetail = id => {
    detailEventId = id;
    previousDetail(id);
    const section = document.querySelector('#detail .dialog-section');
    if (!section || section.querySelector('.player-list')) return;
    const roster = window.CUE_GET_EVENT_PLAYERS(id);
    if (!roster.length) return;
    section.innerHTML = `<h3>已公布的参赛选手 · ${roster.length} 人</h3><div class="player-list">${roster.map(p =>
      `<span class="player-pill">${escape(p.name)}</span>`).join('')}</div>`;
  };
  document.addEventListener('click', event => {
    const filter = event.target.closest('[data-draw-filter]');
    if (filter) {
      const panel = filter.closest('.inline-bracket');
      const id = panel.dataset.inlineEventId;
      const day = panel.querySelector('[data-draw-filter="day"][aria-pressed="true"]').value;
      drawFilters.set(id, filter.dataset.drawFilter === 'day' ? { day: filter.value } : { day, clock: filter.value });
      refreshView();
      return;
    }
    const link = event.target.closest('[data-event-progress]');
    if (!link) return;
    event.preventDefault();
    const id = link.dataset.eventProgress;
    const tournament = events.find(item => item.id === id);
    document.getElementById('detail').close();
    state.nav = 'results';
    state.statuses = new Set(['live', 'ended']);
    state.types.add(tournament.type);
    state.regions.add(tournament.region);
    state.leagueStage = null;
    state.expandedEvent = id;
    render();
    document.querySelector(`[data-inline-event="${id}"]`)?.scrollIntoView({ block: 'start' });
  });
  const previousWinner = winnerField;
  winnerField = (event, eventStatus) => {
    const winner = snapshot?.events?.[event.id]?.winner;
    if (!winner || event.champion || event.paused) return previousWinner(event, eventStatus);
    const photo = playerPhotos[winner] || playerPhotos[winner.replace(/'/g, '’')];
    if (photo) return previousWinner({ ...event, champion: { name: player(winner), en: winner,
      photo, credit: 'WST 官方赛事结果' } }, eventStatus);
    return `<span class="event-row-field winner-field" style="display:block!important"><small>冠军</small><strong>${escape(player(winner))}</strong></span>`;
  };

  let lastDrawRepair = -Infinity;
  let modelLoading = false;
  function auditDraws() {
    const health = {};
    for (const [id, data] of Object.entries(snapshot?.events || {})) {
      const event = events.find(item => item.id === id);
      if (!event) continue;
      const info = drawInfo(event, data);
      health[id] = { state: info?.state || 'error', reason: info?.reason || (!info ? '签表模型加载失败，正在重试' : ''),
        fetchedAt: data.fetchedAt, matches: info?.matches?.length || 0, source: data.source };
      const panel = document.querySelector(`[data-inline-event-id="${id}"]`);
      const expected = info?.state === 'ready' && showDraw(id, info);
      if (panel && state.expandedEvent === id && expected && !panel.querySelector('.bracket-stage')) {
        health[id].state = 'error';
        health[id].reason = '官方已有正赛对阵，但页面签表缺失';
        if (Date.now() - lastDrawRepair >= 60000) {
          lastDrawRepair = Date.now();
          console.warn('[snooker] draw-render-missing', { id, source: data.source });
          setTimeout(refreshView, 1000);
        }
      }
    }
    for (const [id, failure] of Object.entries(snapshot?.failures || {})) {
      if (events.some(event => event.id === id)) health[id] = { ...health[id], state: health[id]?.state || 'pending',
        lastAttemptAt: failure.checkedAt, warning: failure.message };
    }
    window.CUE_DRAW_HEALTH = health;
  }
  function retryDrawModel() {
    if (window.CueDrawModel || modelLoading) return;
    modelLoading = true;
    const script = document.createElement('script');
    const timer = setTimeout(() => finish(false), 15000);
    let done = false;
    function finish(ok) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      script.remove();
      modelLoading = false;
      if (ok) refreshView();
    }
    script.src = `./draw-model.js?checked=${Date.now()}`;
    script.onload = () => finish(Boolean(window.CueDrawModel));
    script.onerror = () => finish(false);
    document.head.append(script);
  }
  const previousRender = render;
  render = () => {
    previousRender();
    queueMicrotask(auditDraws);
    if ((state.nav === 'rankings' && state.rankingYear === 2026) || state.nav === 'players') {
      const badge = document.querySelector('.snapshot');
      const delayed = rankingFailed || !rankingSnapshot || Date.now() - Date.parse(rankingSnapshot.fetchedAt) > 60 * 60 * 1000;
      if (badge) {
        badge.textContent = rankingSnapshot ? `${delayed ? '排名同步延迟' : '排名已同步'} · ${time(rankingSnapshot.fetchedAt)}` : '排名等待同步';
        badge.title = 'WST Official 官方世界排名；仅成功获取后更新同步时间';
      }
    }
    const selectedEvents = events.filter(eventInYear);
    const records = selectedEvents.map(event => snapshot?.events?.[event.id]).filter(Boolean);
    const currentRecords = selectedEvents.filter(event => previousStatus(event) === 'live')
      .map(event => snapshot?.events?.[event.id]);
    const latest = records.sort((a, b) => b.fetchedAt.localeCompare(a.fetchedAt))[0];
    const latestCurrent = currentRecords.filter(Boolean).sort((a, b) => b.fetchedAt.localeCompare(a.fetchedAt))[0] || latest;
    const delayed = currentRecords.some(record => !record || stale(record));
    const badge = document.querySelector('.snapshot');
    if (badge && !['rankings', 'players'].includes(state.nav)) {
      badge.textContent = latestCurrent ? `${usingFallback ? '上次同步' : delayed ? '同步延迟' : '赛果同步'} · ${time(latestCurrent.fetchedAt)}` : '等待赛果同步';
      badge.title = latest ? 'WST 官方比分；云函数每 5 分钟采集，页面每分钟检查更新' : '尚未取得 WST 比分数据';
    }
    if (['year', 'schedule', 'results', 'favorites'].includes(state.nav)) {
      const note = document.querySelector('.bottom-note');
      if (note) note.innerHTML = '<span>WST 比分由云函数每 5 分钟采集 · 页面每分钟检查更新 · 北京时间</span>' +
        `<span>${latest ? delayed ? '同步延迟，保留上次有效数据' : '查看赛事对阵中的各场比赛状态' : '等待首次同步'}</span>`;
    }
  };

  const style = document.createElement('style');
  style.textContent = '.dialog-progress-link{flex:none;margin:12px 0 0;color:var(--selection);font-size:14px;white-space:nowrap}.live-score-rounds{max-height:none;overflow:visible;align-items:start}.match-entrant .match-name>small{display:none!important}.match-flag{filter:none!important;opacity:1!important;mix-blend-mode:normal!important;isolation:isolate}.match-flag svg,.match-flag svg *{filter:none!important;opacity:1!important;forced-color-adjust:none}@media(max-width:680px){.live-score-rounds{flex-direction:column}.live-score-rounds .inline-bracket-round{flex:none;min-width:0;width:100%}}';
  document.head.append(style);
  document.addEventListener('error', event => {
    if (event.target instanceof HTMLImageElement && event.target.closest('.match-portrait,.profile-choice,.ronnie-main-photo,.rank-avatar') && !event.target.src.endsWith('/player-placeholder.svg')) {
      event.target.src = './player-placeholder.svg';
      event.target.alt = '暂无可用官方照片';
      event.target.title = '暂无可用官方照片';
    }
  }, true);

  function refreshView() {
    const position = { left: scrollX, top: scrollY };
    const favoritesOpen = state.nav === 'favorites' && document.querySelector('.details-list')?.closest('details')?.open;
    const panel = document.querySelector('.live-score-rounds');
    const panelScroll = panel ? { top: panel.scrollTop, left: panel.scrollLeft } : null;
    const earlierOpen = Boolean(document.querySelector('.earlier-matches[open]'));
    render();
    if (favoritesOpen) document.querySelector('.details-list')?.closest('details')?.setAttribute('open', '');
    if (document.getElementById('detail')?.open && detailEventId) showDetail(detailEventId);
    if (earlierOpen) document.querySelector('.earlier-matches')?.setAttribute('open', '');
    if (panelScroll) document.querySelector('.live-score-rounds')?.scrollTo(panelScroll);
    window.scrollTo(position);
  }

  function followsToday() {
    if (state.nav === 'schedule' || (state.nav === 'year' && state.view === 'month')) return currentCalendarMonth(state.month);
    return state.year === Number(TODAY.slice(0, 4));
  }

  function syncCalendarDay() {
    const today = beijingCalendarDate.format(new Date());
    if (TODAY !== today) {
      const followToday = followsToday();
      TODAY = today;
      CURRENT_MONTH = Number(today.slice(5, 7)) - 1;
      const year = Number(today.slice(0, 4));
      if (followToday && calendarYears.includes(year) && (state.year !== year || state.month !== CURRENT_MONTH)) {
        state.year = year;
        state.month = CURRENT_MONTH;
        updateYearParameter();
        if (state.expandedEvent && !events.some(event => event.id === state.expandedEvent && eventInYear(event))) state.expandedEvent = null;
      }
      refreshView();
    }
  }

  function scheduleMidnight() {
    const next = Date.parse(TODAY + 'T00:00:00+08:00') + 86400000;
    setTimeout(() => {
      syncCalendarDay();
      scheduleMidnight();
    }, Math.max(1, next - Date.now()));
  }

  async function poll() {
    syncCalendarDay();
    retryDrawModel();
    auditDraws();
    if (loading) return;
    loading = true;
    try {
      const cloudData = await window.CUE_LOAD_CLOUD_SCORES?.();
      if (cloudData?.version === 1 && cloudData.events) {
        const payload = JSON.stringify(cloudData);
        const oldFailure = readFailed;
        readFailed = false;
        const next = window.CueScoreCache?.merge(cloudData, snapshot) || cloudData;
        applyRankings(next);
        observeResults(next);
        snapshot = next;
        usingFallback = false;
        if (payload !== lastPayload || oldFailure || Object.values(window.CUE_DRAW_HEALTH || {}).some(info => info.state === 'error')) {
          lastPayload = payload;
          refreshView();
        }
        if (cloudData.rankings && staticLoaded) { loading = false; return; }
      }
    } catch (error) {
      console.debug('[snooker] cloud snapshot unavailable, using static fallback', error);
    }
    const script = document.createElement('script');
    script.src = `./live-scores.js?checked=${Date.now()}`;
    const timer = setTimeout(() => finish(false), 15000);
    let done = false;
    function finish(ok) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      script.remove();
      loading = false;
      const oldFailure = readFailed;
      readFailed = !ok;
      usingFallback = true;
      const data = window.CUE_LIVE_SCORES;
      if (ok && data?.version === 1 && data.events) {
        staticLoaded = true;
        // The cloud may still serve the older score-only schema. Keep its newer match records.
        if (snapshot?.events) {
          for (const [id, record] of Object.entries(snapshot.events)) {
            if (!data.events[id] || record.fetchedAt > data.events[id].fetchedAt) data.events[id] = record;
          }
        }
        snapshot = window.CueScoreCache?.merge(data, snapshot, window.CueScoreCache.read()) || data;
        applyRankings(snapshot);
        const payload = JSON.stringify(snapshot);
        if (payload !== lastPayload || oldFailure) {
          lastPayload = payload;
          refreshView();
          return;
        }
      }
      if (oldFailure !== readFailed || snapshot) refreshView();
    }
    script.onload = () => finish(true);
    script.onerror = () => finish(false);
    document.head.append(script);
  }
  render();
  window.addEventListener('calendar-before-update', event => {
    event.detail.snooker = { nav: state.nav, view: state.view, year: state.year, month: state.month,
      followToday: followsToday(), expandedEvent: state.expandedEvent };
  });
  window.addEventListener('calendar-after-update', event => {
    const saved = event.detail.snooker;
    if (!saved) return;
    if (['year','schedule','results','locations','rankings','players','favorites'].includes(saved.nav)) state.nav = saved.nav;
    if (['year','month'].includes(saved.view)) state.view = saved.view;
    const follow = saved.followToday && calendarYears.includes(Number(TODAY.slice(0, 4)));
    const year = follow ? Number(TODAY.slice(0, 4)) : saved.year;
    const month = follow ? CURRENT_MONTH : saved.month;
    if (calendarYears.includes(year)) { state.year = year; updateYearParameter(); }
    if (Number.isInteger(month) && month >= 0 && month < 12) state.month = month;
    state.expandedEvent = events.some(item => item.id === saved.expandedEvent && eventInYear(item)) ? saved.expandedEvent : null;
    render();
    if (state.expandedEvent) document.querySelector('.details-list')?.closest('details')?.setAttribute('open','');
  });
  poll();
  scheduleMidnight();
  window.addEventListener('focus', poll);
  window.addEventListener('pageshow', syncCalendarDay);
  window.addEventListener('online', poll);
  setInterval(poll, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
})();
