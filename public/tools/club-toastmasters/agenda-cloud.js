'use strict';

// The parent owns the WeChat session. The server independently authorizes every private request.
const bridge = window.frameElement;
const issues = $('#issues');
const state = $('.save-state');
let admin = false, selectedId = '', revision = 0, publishedRevision = 0, list = [];
let dirty = false, saving, busy = false, generation = 0, saveTimer, saveError = '';
const knownMedia = new Map();
const canEdit = () => Boolean(admin && data && !preview && !busy);
const errorText = error => error?.message || '云端暂时不可用，请刷新重试';

async function request(action, payload = {}) {
  try {
    return await bridge.requestAgenda({action,...payload});
  } catch (error) {
    if (['signedOut','forbidden'].includes(error.reason) && admin) {
      admin = false;
      empty('管理权限已失效', '请刷新页面，重新确认微信身份。', 'reload');
    }
    throw error;
  }
}
function syncControls() {
  document.body.classList.toggle('admin-ready',Boolean(admin && data));
  document.body.classList.toggle('loading',busy);
  sheet.inert = busy;
  sheet.setAttribute('aria-busy', String(busy));
  issues.disabled = busy;
  issues.hidden = !list.length;
  $('.brand').lastChild.textContent = admin ? '流程管理' : '会议流程';
  $('[data-act=export]').hidden = !data;
  const label = $('.issue-state');
  label.hidden = !(admin && data);
  label.textContent = !publishedRevision ? '草稿' : dirty || saving || revision !== publishedRevision ? '有未发布修改' : '已发布';
  label.classList.toggle('live',Boolean(publishedRevision && !dirty && !saving && revision === publishedRevision));
  state.classList.toggle('failed',Boolean(saveError));
  state.replaceChildren();
  state.innerHTML = icon(saveError ? 'alert' : 'save');
  state.append(saveError || (saving ? '正在保存…' : dirty ? '尚未保存' : '已保存到云端'));
  $('[data-act=publish]').disabled = busy || Boolean(saving) || (!dirty && revision === publishedRevision);
  $('[data-act=save]').disabled = busy || Boolean(saving) || (!dirty && !saveError);
  $('[data-act=copy-issue]').disabled = busy;
  $('[data-act=preview]').disabled = busy;
}
function resetSelection() {
  generation++;
  clearTimeout(saveTimer);
  dirty = false;
  saveError = '';
  past.length = future.length = 0;
  folded.clear();
  knownMedia.clear();
  if (dialog.open) dialog.close();
  menu.hidePopover();
  $('#picture').onchange = $('#backup').onchange = null;
  data = null;
  selectedId = '';
  revision = publishedRevision = 0;
  sheet.classList.remove('show-info');
  updateHistory();
}
function empty(title, detail, action) {
  resetSelection();
  list = [];
  issues.replaceChildren();
  preview = !admin;
  document.body.classList.toggle('preview',preview);
  const options = {
    reload:['undo','重新加载'], create:['plus','使用第 6 期模板新建'], login:['people','微信扫码登录']
  };
  const [symbol,label] = options[action] || [];
  sheet.innerHTML = `<section class="card blank">
    <div class="empty-symbol">${icon('book')}</div>
    <h1>${esc(title)}</h1><p>${esc(detail)}</p>
    ${label ? `<button data-act="${action}" class="btn ${action==='login'?'':'primary'}">${icon(symbol)}${label}</button>` : ''}
    <img alt="" src="${assets.skyline}">
  </section>`;
  syncControls();
}
function showIssues() {
  issues.replaceChildren(...list.map(item => new Option(
    [item.issue, item.topic, item.date].filter(Boolean).join(' · '),item.id
  )));
  issues.value = selectedId;
}
function info(id, snapshot, result) {
  return {id,issue:snapshot.issue,topic:snapshot.topic,date:snapshot.date,revision:result.revision,publishedRevision:result.publishedRevision};
}
function openIssue(id, snapshot, result) {
  resetSelection();
  selectedId = id;
  data = snapshot;
  revision = result.revision;
  publishedRevision = result.publishedRevision;
  preview = !admin;
  const existing = list.find(item => item.id===id);
  if (existing) Object.assign(existing,info(id,snapshot,result));
  else list.unshift(info(id,snapshot,result));
  showIssues();
  render();
  window.scrollTo(0,0);
}

// Only these fields are images. Free text, including remarks, is always left intact.
function visitImages(s, map) {
  s.logo = map(s.logo);
  for (const card of s.cards) {
    if (card.type==='poster') {
      card.portrait = map(card.portrait);
      card.qr = map(card.qr);
    }
    if (card.type==='image') card.src = map(card.src);
    if (card.type==='codes') for (const code of card.codes) code.image = map(code.image);
  }
}
async function parallel(values, task) {
  const results = [];
  for (let i=0;i<values.length;i+=3) {
    results.push(...await Promise.all(values.slice(i,i+3).map(task)));
  }
  return results;
}
async function snapshotForUpload(value) {
  if (!validDraft(value) || !value.issue.trim()) throw Error('请填写期号并检查流程内容');
  const refs = new Map();
  visitImages(value, src => {
    if (!src.startsWith('data:')) return src;
    if (!refs.has(src)) refs.set(src, 'asset:'+refs.size);
    return refs.get(src);
  });
  const images = [...refs.keys()];
  const parts = images.map(src => Math.ceil((src.length-src.indexOf(',')-1)/262144));
  if (images.length>64 || parts.some(n=>n>108) || parts.reduce((a,b)=>a+b,0)>120) {
    throw Error('图片过多或过大，请压缩后重试');
  }
  value.assets = [];
  for (const src of images) {
    if (!knownMedia.has(src)) {
      const mime = src.slice(5,src.indexOf(';'));
      const encoded = src.slice(src.indexOf(',')+1);
      const slices = [];
      for (let i=0;i<encoded.length;i+=262144) slices.push(encoded.slice(i,i+262144));
      const chunks = await parallel(slices,async chunk => (await request('put',{chunk})).hash);
      knownMedia.set(src,{mime,chunks});
    }
    value.assets.push(knownMedia.get(src));
  }
  return value;
}
async function loadIssue(id) {
  const args = {id,public:!admin};
  const result = await request('read',args);
  const snapshot = result.snapshot;
  const images = [];
  for (const asset of snapshot.assets) {
    const blocks = await parallel(asset.chunks,async hash => (await request('chunk',{...args,hash})).chunk);
    images.push('data:'+asset.mime+';base64,'+blocks.join(''));
  }
  const assetsForCache = snapshot.assets;
  delete snapshot.assets;
  visitImages(snapshot,src => src.startsWith('asset:') ? images[Number(src.slice(6))] : src);
  if (!validDraft(snapshot)) throw Error('流程格式不正确，请联系管理员');
  openIssue(id,snapshot,result);
  images.forEach((src,i) => knownMedia.set(src,assetsForCache[i]));
}
function persist() {
  if (!canEdit()) return;
  dirty = true;
  saveError = '';
  syncControls();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveNow().catch(showSaveError),1800);
}
function showSaveError(error) {
  if (!admin) return;
  saveError = '保存失败';
  syncControls();
  notify(errorText(error));
}
async function saveNow() {
  clearTimeout(saveTimer);
  if (saving) await saving;
  if (!admin || !data || !dirty) return;
  const id = selectedId, expectedRevision = revision, epoch = generation;
  const snapshot = clone(data);
  dirty = false;
  saving = (async () => {
    const payload = await snapshotForUpload(snapshot);
    if (epoch!==generation || !admin) throw Error('当前期次或权限已更改');
    const saved = await request('save',{id,expectedRevision,snapshot:payload});
    if (epoch!==generation) return;
    revision = saved.revision;
    publishedRevision = saved.publishedRevision;
    Object.assign(list.find(item=>item.id===id),info(id,payload,saved));
    saveError = '';
    showIssues();
  })();
  syncControls();
  try { await saving; }
  catch(error) {
    if (generation===epoch) { dirty=true; saveError='保存失败'; }
    throw error;
  } finally { saving = null; syncControls(); }
}
async function exclusive(task) {
  if (busy) return;
  busy = true;
  syncControls();
  try {
    await saveNow();
    if (saveError) return;
    await task();
  } catch(error) {
    issues.value = selectedId;
    notify(errorText(error));
  } finally { busy=false; syncControls(); }
}
issues.onchange = () => {
  const id = issues.value;
  if (!id || id===selectedId) return;
  exclusive(() => loadIssue(id));
};
function newIssue(template) {
  if (!admin || busy) return;
  const next = list.reduce((n,item) => Math.max(n,Number(item.issue.match(/\d+/)?.[0])||0),0)+1;
  const suggested = template ? '第 6 期' : '第 '+next+' 期';
  const source = template ? '第 6 期模板' : data.issue;
  modal(template ? '创建首期草稿' : '复制为新一期',`
    <p>复制「${esc(source)}」的环节、人员、备注和海报。新一期将单独保存，发布前仅管理员可见。</p>
    ${input('新期号','issue',suggested,'required maxlength="64" autofocus')}
    ${input('会议日期','date',template ? '2026-12-26' : '','type="date"')}`, values => exclusive(async () => {
    if (!admin) return;
    const id = crypto.randomUUID();
    const draft = template ? (await request('read',{id:'template'})).snapshot : clone(data);
    delete draft.assets;
    draft.issue = values.issue.trim();
    draft.date = values.date;
    if (list.some(item=>item.issue.replace(/\s/g,'')===draft.issue.replace(/\s/g,''))) throw Error('该期号已存在，请填写新期号');
    const payload = await snapshotForUpload(clone(draft));
    const result = await request('save',{id,expectedRevision:0,snapshot:payload});
    openIssue(id,draft,result);
    notify('已创建云端草稿');
  }), '创建草稿');
}
function confirmPublish() {
  if (!canEdit()) return;
  const {end,over} = calculate(data.groups);
  modal('发布会议流程',`
    <p>确认向所有人发布「${esc(data.issue)} · ${esc(data.topic)}」？${publishedRevision?'本次发布将更新这一期的公开内容。':'发布后，访客也可查看本期。'}</p>
    <p>预计结束 ${clock(end)}${over?'，超时 '+duration(over):''}。</p>`, () => exclusive(async () => {
    if (!admin || !data || dirty) return;
    const result = await request('publish',{id:selectedId,expectedRevision:revision});
    publishedRevision = result.publishedRevision;
    list.find(item=>item.id===selectedId).publishedRevision = publishedRevision;
    notify('本期已发布，所有人均可查看');
  }), '确认发布');
}
window.addEventListener('beforeunload', e => {
  if (admin && (dirty || saving)) { e.preventDefault(); e.returnValue=''; }
});
async function start() {
  if (!bridge?.requestAgenda) {
    if (window.top === window) return location.replace('./#/pages/agenda/index');
    return empty('请从俱乐部导航打开流程', '刷新俱乐部页面后重新进入。');
  }
  bridge.beforeLeave = async () => {
    if (!admin || !data) return true;
    if (busy) { notify('请等待当前操作完成'); return false; }
    if (!dirty && !saving) return true;
    await exclusive(() => {});
    return !dirty && !saveError;
  };
  busy = true;
  empty('正在读取会议流程', '正在连接俱乐部云端…');
  try {
    const result = await request('list');
    admin = result.admin === true;
    list = result.issues;
    if (list.length) await loadIssue(list[0].id);
    else if (admin) empty('创建第一期会议流程', '从第 6 期模板开始，草稿仅管理员可见。', 'create');
    else empty('暂无已发布的流程','管理员发布后，各期会议流程会显示在这里。',bridge.signIn ? 'login' : '');
  } catch (error) {
    empty('暂时无法加载会议流程',errorText(error),'reload');
  } finally { busy=false; syncControls(); }
}
start();
