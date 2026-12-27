import {icon,logo} from './icons.js'
import {parseDocument} from './importer.js'
import {render,makeZip} from './exports.js'
import {listProjects,loadProject,saveProject,addAsset,assetFile,chooseRoot,browserRoot} from './storage.js'

const $ = s => document.querySelector(s)
const $$ = s => [...document.querySelectorAll(s)]
const esc = s => String(s ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const uid = () => crypto.randomUUID()
const pad = n => String(n).padStart(2,'0')
const round = n => Math.round(n*1000)/1000
const time = n => {
  if (n == null || n==='') return '–:–'
  const ms=Math.round(1000*n), secs=Math.floor(ms/1000)
  return (secs>=3600 ? pad(Math.floor(secs/3600))+':' : '')+pad(Math.floor(secs/60)%60)+':'+pad(secs%60)+(ms%1000 ? '.'+String(ms%1000).padStart(3,'0').replace(/0+$/,'') : '')
}
function lengthOf(seg) {
  if (seg.start!=null && seg.end>seg.start) return round(seg.end-seg.start)
  if (seg.duration) return seg.duration
  if (seg.scenes.length && seg.scenes.every(m=>m.duration>0)) return round(seg.scenes.reduce((v,m)=>v+m.duration,0))
  return null
}
const makeSegment = (text='') => ({id:uid(),title:'',text,refs:[],scenes:[],start:null,end:null})
const blank = title => ({id:uid(),title,settings:{ratio:'16:9',refs:[]},segments:[],assets:[]})
const button = (action,ico,label='',cls='',title='',attrs='') =>
  `<button type="button" class="${cls}" data-action="${action}" ${title?`title="${esc(title)}" aria-label="${esc(title)}"`:''} ${attrs}>${ico?icon(ico):''}${label?`<span>${label}</span>`:''}</button>`
const ib = (action,ico,title,cls='',attrs='') => button(action,ico,'','icon-btn '+cls,title,attrs)
const byId = (list,id) => list.find(x=>x.id===id)
const main=$('#main'),modal=$('#modal'),menu=$('#menu')
let library,project,active,filter='all',search='',opened=new Set()
let undo=[],redo=[],saveTimer,saved='',saving,typing,toastTimer,submitDialog,uploadCallback,docCallback
let uploading=false
const getSegment = id => byId(project.segments,id)
const getAsset = id => byId(project.assets,id)
const urls=new Map()
const mediaURL = id => urls.get(id)

function notify(text,bad=false) {
  const el=$('#toast')
  el.textContent=text
  el.className=bad?'show warn':'show'
  if (modal.open) modal.append(el)
  else document.body.append(el)
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>el.className='',bad?5500:2600)
}
function fail(e) {if(e.name!=='AbortError') notify(e.message||String(e),true)}
function status(label='已自动保存',error=false) {
  const el=$('#saveState')
  if (el) {el.innerHTML=icon('cloud',16)+label;el.classList.toggle('error',error)}
}
async function flush() {
  clearTimeout(saveTimer)
  if (saving) await saving
  const state=JSON.stringify(project)
  if (!project||saved===state) return
  status('正在保存')
  saving=saveProject(JSON.parse(state)).then(()=>{
    saved=state
    status(saved===JSON.stringify(project)?'已自动保存':'待保存')
  }).catch(e=>{status('保存失败，点击重试',true);throw e}).finally(()=>saving=null)
  await saving
}
function changed() {
  clearTimeout(saveTimer)
  status('待保存')
  saveTimer=setTimeout(()=>flush().catch(fail),380)
  $('#top [data-action="undo"]').disabled=!undo.length
  $('#top [data-action="redo"]').disabled=!redo.length
}
function checkpoint(key='') {
  if (!key || key!==typing) {
    undo.push({data:JSON.stringify(project),active})
    if(undo.length>30) undo.shift()
    redo=[]
  }
  typing=key
}
function historyStep(from,to) {
  if (!from.length) return
  if (uploading) return notify('素材正在上传，请稍后撤销或重做。')
  typing=''
  to.push({data:JSON.stringify(project),active})
  const prev=from.pop(), assets=project.assets
  project=JSON.parse(prev.data)
  project.assets=assets
  byId(library.projects,project.id).title=project.title
  active=prev.active
  opened=new Set([active])
  draw();changed();reveal(active)
}
window.addEventListener('beforeunload',e=>{
  if (uploading || (project && JSON.stringify(project)!==saved)) {
    e.preventDefault()
    e.returnValue=''
  }
})
document.addEventListener('visibilitychange',()=>{if(document.hidden) flush().catch(fail)})

async function load(id) {
  await flush()
  const next=id ? await loadProject(id) : null
  if (next) {
    const validId=x=>typeof x==='string' && /^[a-zA-Z0-9_-]+$/.test(x)
    if(!next.settings || !Array.isArray(next.assets) ||
      !next.assets.every(a=>validId(a.id) && ['image','video','audio'].includes(a.kind)) ||
      !next.segments.every(s=>validId(s.id) && Array.isArray(s.scenes) &&
        s.scenes.every(m=>validId(m.id) && Array.isArray(m.refs) && (!m.duration||Number.isFinite(m.duration))))) {
      throw Error('项目内容不完整，请打开有效的视频项目文件夹。')
    }
  }
  for(const url of urls.values()) URL.revokeObjectURL(url)
  urls.clear()
  let missing=0
  await Promise.all((next?.assets||[]).map(async item=>{
    try {urls.set(item.id,URL.createObjectURL(await assetFile(id,item.id)))}
    catch {missing++}
  }))
  project=next
  saved=JSON.stringify(project)
  active=project?.segments[0]?.id
  opened=new Set([active])
  undo=[];redo=[];typing='';filter='all';search=''
  closeDialog();dismiss();draw()
  if(missing) notify(`有 ${missing} 个素材无法读取，请检查本地文件。`,true)
  main.scrollTop=0
  if(!project) newProject()
}
async function create(title) {
  await flush()
  const p=await saveProject(blank(title),true)
  library.projects.push({id:p.id,title})
  await load(p.id)
  importDialog()
}
function drawTop() {
  const title=project?.title||'视频工作台'
  document.title=title+' · AI视频流'
  $('#top').innerHTML=`<a class="brand" href="../" title="返回实用工具" aria-label="AI视频流，返回实用工具">${logo}<strong>AI视频流</strong></a>
    <i class="divider"></i>
    ${button('projects','folder',esc(title)+icon('down',15),'project-switch','切换或新建项目')}
    <button id="saveState" data-action="save"></button><div class="spacer"></div>
    <div class="history">${ib('undo','undo','撤销上次编辑','',undo.length?'':'disabled')}${ib('redo','redo','重做','',redo.length?'':'disabled')}</div>
    <i class="divider history"></i>
    ${button('preview','eye','预览文案','outline preview-btn','预览文案')}
    ${button('export','download','导出全部','primary export-all','导出全部')}`
  status(saved===JSON.stringify(project)?'已自动保存':'待保存')
}
function drawOutline() {
  const list=project.segments
  $('#outline').innerHTML=`<div class="aside-top">
      ${button('global','settings','全片设置','global-btn')+ib('dismiss','close','关闭目录','narrow')}
    </div>
    <div class="side-title">段落目录 <span class="count">${list.length}</span><div class="spacer"></div>${ib('newSeg','plus','添加段落')}</div>
    <div class="segment-nav">
      ${list.map((s,i)=>`<button class="nav-item ${s.id===active?'selected':''}" data-action="jump" draggable="true" data-seg="${s.id}">
        <span class="nav-no">${pad(i+1)}</span><span class="truncate">${esc(s.title||'未命名段落')}</span>
        <small>${time(lengthOf(s))}</small></button>`).join('')}
      ${button('newSeg','plus','添加段落','nav-add')}
    </div>
    <div class="side-end">${button('projects','folder','项目管理','manager')}</div>`
}
function thumb(a) {
  if (!a || !mediaURL(a.id)) return icon('image',24)
  if (a.kind==='image') return `<img loading="lazy" draggable="false" alt="${esc(a.name)}" src="${mediaURL(a.id)}">`
  if (a.kind==='video') return `<video muted preload="metadata" src="${mediaURL(a.id)}#t=0.1"></video><b class="play">${icon('play',14)}</b>`
  return icon('music',26)
}
function tiles(items,select=false) {
  return items.map(a=>`<button type="button" data-action="${select?'choose':'view'}" data-asset="${a.id}" class="tile" title="${esc(a.name)}" draggable="${!select}">
    <div class="tile-image ${a.kind}">${thumb(a)}</div><span class="truncate">${esc(a.name)}</span></button>`).join('')
}
function fillGrid() {
  const found=project.assets.filter(a=>(filter==='all'||a.kind===filter)&&a.name.toLowerCase().includes(search.toLowerCase()))
  $('#grid').innerHTML=tiles(found)||`<p class="empty">这里还没有匹配的素材</p>`
}
function drawLibrary() {
  const entries=[['all','全部'],['image','图片'],['video','视频'],['audio','音频']]
  $('#library').innerHTML=`<div class="lib-title"><h2>素材库</h2><span class="count">${project.assets.length}</span><div class="spacer"></div>
    ${ib('search','search','搜索素材')+ib('toggleLib','panel','收起素材库')}</div>
    <input id="search" placeholder="搜索文件名" aria-label="搜索素材" value="${esc(search)}" ${search?'':'hidden'}>
    <div class="tabs">${entries.map(([key,name])=>button('filter','',name,key===filter?'current':'','',`data-key="${key}"`)).join('')}</div>
    <button class="upload" data-action="upload">${icon('upload',21)} 上传素材</button>
    <div class="asset-grid" id="grid"></div>
    <div class="lib-note">${icon('move',15)} 拖拽素材到分镜即可关联</div>`
  fillGrid()
}
function sceneRow(m,j) {
  const a=getAsset(m.refs[0])
  return `<div class="shot" data-scene="${m.id}">
    <div class="drag" draggable="true" title="拖动调整分镜顺序">${icon('grip',15)}</div>
    <button class="still ${a?'':'blank'}" data-action="shotRefs" title="选择或关联素材">
      ${thumb(a)}<b>${pad(j+1)}</b>${m.refs.length>1?`<em>+${m.refs.length-1}</em>`:''}</button>
    <button class="shot-info" data-action="editShot" title="编辑分镜">
      <span class="visual ${m.visual?'':'muted'}">${esc(m.visual||'添加画面建议…')}</span>
      <div class="shot-meta">
        <span>${icon('clock',14)}${m.duration?m.duration+' 秒':'时长'}</span>
        <span>${icon('camera',15)}${esc(m.motion||'运镜')}</span>
        <span>${icon('switch',14)}${esc(m.transition||'转场')}</span>
      </div>
    </button>
    <div class="shot-buttons">${ib('copyShot','copy','复制单幕提示词')+ib('shotMenu','more','分镜操作')}</div>
  </div>`
}
function segmentCard(s,i) {
  const expanded=opened.has(s.id)
  return `<article class="card ${expanded?'expanded':''} ${s.id===active?'current':''}" data-seg="${s.id}">
    <div class="card-title" data-action="toggle">
      <span class="number">${pad(i+1)}</span>
      <h3 class="truncate">${esc(s.title||'未命名段落')}</h3>
      ${expanded?ib('rename','edit','修改段落标题','rename'):''}
      <span class="duration">${icon('clock',15)}${time(lengthOf(s))}</span>
      <div class="spacer"></div>
      ${!expanded?`<span class="muted shots-count">${s.scenes.length} 幕</span>`:''}
      ${ib('segMenu','more','段落操作')+ib('toggle',expanded?'up':'down',expanded?'收起段落':'展开段落')}
    </div>
    ${!expanded?'':`<div class="card-body">
      <div class="narration-editor">
      <div class="subhead">${icon('text')}旁白文案
        ${s.start!=null && s.end!=null?button('segSettings','',time(s.start)+' – '+time(s.end),'source-time','原片时间'):''}
        <div class="spacer"></div>${button('split','cut','分段','inline','在光标处分段 (Ctrl + Enter)')}</div>
      <textarea class="narration" rows="2" placeholder="输入或粘贴旁白文案，在光标处点击「分段」…" aria-label="第 ${i+1} 段旁白文案">${esc(s.text)}</textarea>
      </div>
      <div class="subhead shots-title">${icon('movie',18)}分镜画面 <span class="count">${s.scenes.length}</span>
        <div class="spacer"></div>${button('addShot','plus','添加一幕','inline accent')}</div>
      <div class="shots">${s.scenes.map(sceneRow).join('')||button('addShot','plus','添加第一幕，或拖入素材','empty-shot')}</div>
      <div class="card-end">${button('segSettings','settings','段落设置','inline','配音、音乐、风格与时间设置')}
        <div class="spacer"></div>
        ${button('copySeg','copy','复制文案','subbutton','复制本段 AI 制作文案')}
        ${button('exportSeg','download','导出本段','tinted')}</div>
    </div>`}
  </article>`
}
function drawEditor() {
  const list=project.segments
  const duration=list.every(s=>lengthOf(s))?time(round(list.reduce((n,s)=>n+lengthOf(s),0))):'时长待定'
  main.innerHTML=`<div class="paper">
    <div class="editor-bar">${ib('nav','list','段落目录','narrow')}
      <h1>分段脚本</h1><div class="summary">${list.length} 段 <i></i> ${list.reduce((n,s)=>n+s.scenes.length,0)} 幕 <i></i> ${duration}</div>
      <div class="spacer"></div>${button('import','import','导入文案','inline import-btn','导入文案')}
      ${ib('fold',opened.size?'collapse':'expand',opened.size?'全部收起':'全部展开','fold')}
      ${ib('toggleLib','panel','打开素材库','open-lib')}
    </div>
    <section>${list.map(segmentCard).join('')||`<div class="welcome">${icon('movie',42)}<h2>从一篇文案开始</h2><p>粘贴全文，或导入 Word、字幕和文本文件。</p>${button('import','import','导入文案','primary')}${button('newSeg','plus','新建段落','outline')}</div>`}</section>
    ${list.length?button('newSeg','plus','添加段落','end-add'):''}</div>`
  $$('.narration').forEach(fit)
}
function draw() {
  drawTop()
  if (!project) {
    main.innerHTML=''; $('#outline').innerHTML=''; $('#library').innerHTML=''
    return
  }
  drawOutline();drawLibrary();drawEditor()
}
function fit(el) {
  const top=main.scrollTop
  el.style.height='auto'
  el.style.height=el.scrollHeight+2+'px'
  main.scrollTop=top
}
function reveal(id) {
  const el=main.querySelector(`article[data-seg="${id}"]`)
  if(el) main.scrollTo({top:el.offsetTop-18,behavior:'instant'})
}
function dismiss() {
  document.body.classList.remove('show-nav','show-lib')
  menu.hidden=true
}
function refresh(id,scroll=false) {
  active=id
  if (id) opened.add(id)
  drawOutline();drawEditor();changed()
  if (scroll) reveal(id)
}
window.addEventListener('resize',()=>$$('.narration').forEach(fit))

function closeDialog() {
  document.body.append($('#toast'))
  modal.close()
  modal.innerHTML=''
  submitDialog=null
}
function dialog(title,content,submit='',handler=null,wide=false,extra='') {
  closeDialog()
  dismiss()
  modal.className=wide?'wide':''
  modal.innerHTML=`<form>
    <div class="dialog-head"><h2 id="dialogTitle">${esc(title)}</h2>${ib('close','close','关闭')}</div>
    <div class="dialog-body">${content}</div>
    ${submit||extra?`<div class="dialog-end">${extra}<div class="spacer"></div>${button('close','',submit?'取消':'关闭','outline')}
      ${submit?`<button type="submit" class="primary">${submit}</button>`:''}</div>`:''}
  </form>`
  submitDialog=handler
  modal.showModal()
}
modal.addEventListener('cancel',e=>{e.preventDefault();closeDialog()})
modal.addEventListener('submit',async e=>{
  e.preventDefault()
  if (!submitDialog) return
  if (uploading) return notify('请等待素材上传完成后再保存。')
  const btn=modal.querySelector('[type=submit]')
  const handler=submitDialog
  try {
    btn.disabled=true
    const data=Object.fromEntries(new FormData(e.target))
    await handler(data)
    if(submitDialog===handler) closeDialog()
  } catch(error){fail(error)} finally {btn.disabled=false}
})
function field(label,name,value='',placeholder='',rows=0,attrs='') {
  const type=rows?'textarea':'input'
  return `<label class="field"><span>${label}</span><${type} name="${name}" placeholder="${esc(placeholder)}" ${attrs}
    ${rows?`rows="${rows}">${esc(value)}</textarea>`:`value="${esc(value)}">`}</label>`
}
function select(label,name,value,options) {
  return `<label class="field"><span>${label}</span><select name="${name}">${options.map(([id,name])=>
    `<option value="${esc(id)}" ${id===value?'selected':''}>${esc(name)}</option>`).join('')}</select></label>`
}
function newProject() {
  dialog('新建视频项目',field('视频名称','title','','输入视频名称',0,'required maxlength="100" autofocus')+
    `<p class="note">项目保存在 ${esc(library.root)}</p>${storageActions()}`,
    '创建项目',d=>create(d.title.trim()||'未命名视频'))
}
function projects() {
  dialog('项目管理',`<div class="project-list">${library.projects.map(p=>
    button('load','movie',esc(p.title)+(project?.id===p.id?icon('check'):'') ,p.id===project?.id?'selected':'','',`data-id="${p.id}"`)).join('')}</div>
    ${button('newProject','plus','新建项目','nav-add')}
    <p class="note">当前保存位置</p><div class="path">${esc(library.root)}</div>
    ${storageActions()}`)
}
function storageActions() {
  const supportsFolders=typeof window.showDirectoryPicker==='function'
  return `<p class="note">项目和素材仅保存在本机。清除网站数据会删除浏览器内的项目。${supportsFolders?'打开本地项目文件夹可直接读写其中的项目，切换位置不会搬移原项目。':'如需读写本地文件夹，请用桌面版 Chrome 或 Edge。'}</p>
    <div class="storage-actions">${supportsFolders?button('root','folder','打开本地项目文件夹','inline accent'):''}
    ${button('browserRoot','grid','浏览器项目','inline')}</div>`
}
async function switchRoot(picker) {
  await flush()
  const next=await picker()
  if(!next) return
  library=next
  await load(library.lastId)
}
function editName(s) {
  dialog('修改段落标题',field('段落标题','title',s.title,'输入标题',0,'maxlength="100" required autofocus'),'保存',d=>{
    checkpoint();s.title=d.title.trim();refresh(s.id)
  })
}
function importDialog() {
  let cues=[]
  const existing=project.segments.length>0
  dialog('导入文案',`<button type="button" class="doc-upload" data-action="docFile">
    ${icon('import',22)}<strong>选择文案或字幕文件</strong><small>TXT · Markdown · Word (.docx) · SRT · VTT</small></button>
    ${field('或直接粘贴全文','text','','在这里粘贴完整文案，导入后可在光标处自由分段。',8,'required')}
    <div class="note" id="docNote"></div>
    ${existing?select('导入位置','where','append',[['append','追加到文末'],['replace','替换现有段落（可撤销）']]):''}`,
    '导入文案',d=>{
      if(!d.text.trim()) throw Error('请先输入文案')
      const s=makeSegment(d.text)
      if(cues.length) {
        const lines=d.text.split('\n')
        if(lines.length!==cues.length) throw Error('字幕行数发生变化，请保留每条字幕一行，或重新导入。')
        s.cues=cues.map((c,i)=>({...c,text:lines[i]}))
        setTimes(s)
      }
      s.title=`第 ${d.where==='replace'?1:project.segments.length+1} 段`
      checkpoint()
      if(d.where==='replace'){project.segments=[];opened.clear()}
      project.segments.push(s);refresh(s.id,true)
      notify(cues.length?'已保留字幕时间码，可在字幕行之间分段':'已导入，在文案中放置光标即可分段')
    },true)
  docCallback=async file=>{
    const target=modal.querySelector('[name=text]')
    const data=await parseDocument(file)
    if(!target?.isConnected) return
    target.value=data.text;cues=data.cues
    $('#docNote').textContent=file.name+' · '+(cues.length?cues.length+' 条字幕，将保留时间码。':'已提取纯文本。')
  }
}
function setTimes(s) {
  s.start=s.cues[0].start
  s.end=s.cues.reduce((end,c)=>Math.max(end,c.end),0)
}
function assignCues(s) {
  if (!s.cues) return
  const lines=s.text.split('\n')
  if (lines.length===s.cues.length) s.cues.forEach((c,i)=>c.text=lines[i])
}
function split(s) {
  const area=main.querySelector(`[data-seg="${s.id}"] .narration`)
  const cut=area.selectionStart
  const lines=s.text.split('\n')
  let idx
  if (s.cues?.length) {
    if(lines.length!==s.cues.length) throw Error('文案行数与字幕不一致。请恢复每条字幕一行，或在段落设置中解除时间码。')
    idx=s.text.slice(0,cut).split('\n').length
    if(s.text[cut-1]==='\n') idx--
    if(s.text[cut]!=='\n' && s.text[cut-1]!=='\n') throw Error('带时间码的文案请在两条字幕之间分段，光标放在行首或行尾。')
  }
  const left=s.text.slice(0,cut).trimEnd(), right=s.text.slice(cut).trimStart()
  if (!left||!right){area.focus();throw Error('先把光标放在文案中间，再点击分段。')}
  function perform(at,keepVoice) {
    checkpoint()
    const pos=project.segments.indexOf(s)+1
    const title=/^第 \d+ 段$/.test(s.title)?'第 '+(pos+1)+' 段':(s.title||'段落').replace(/（续）$/,'')+'（续）'
    const next={...s,id:uid(),title,text:right,scenes:s.scenes.splice(at),refs:[...s.refs],duration:null}
    if(s.voiceId) {
      if(keepVoice!=='next') next.voiceId=''
      if(keepVoice!=='first') s.voiceId=''
    }
    s.text=left;s.duration=null
    if (s.cues?.length) {
      next.cues=s.cues.splice(idx)
      s.text=s.cues.map(c=>c.text).join('\n')
      next.text=next.cues.map(c=>c.text).join('\n')
      setTimes(s);setTimes(next)
    } else {
      if(s.end!=null) notify('拆分后请分别设置两段的配音范围。')
      s.end=s.start=next.end=next.start=null
    }
    project.segments.splice(pos,0,next)
    refresh(next.id,true)
  }
  if(s.scenes.length||s.voiceId||s.duration||(!s.cues?.length && s.end!=null)) {
    const opts=Array.from({length:s.scenes.length+1},(_,i)=>[String(i),i===0?'全部移到后半段':i===s.scenes.length?'全部保留在前半段':`在第 ${i} 幕之后拆开`])
    dialog('在光标处分段',`<p>新段落从「${esc(right.slice(0,28))}」开始。</p>`+
      (s.scenes.length?select('已有分镜如何分配','at',String(s.scenes.length),opts):'')+
      (s.voiceId?select('原来的独立配音文件','keepVoice','library',[['library','只保留在素材库，两段均沿用全片设置'],['first','完整保留在前半段'],['next','完整保留在后半段']]):'')+
      '<p class="note">两段共用原有段落素材和设置。字幕时间会随文案拆分，手填时长需要重新设置。</p>','确认分段',d=>perform(Number(d.at||0),d.keepVoice))
  } else perform(0)
}
function merge(s) {
  const i=project.segments.indexOf(s),next=project.segments[i+1]
  if (!next) return
  dialog('合并下一段','<p>将合并两段的旁白、分镜和素材，保留当前段落的设置。不同的音轨会留在段落素材中。请核对合并后的配音和时间。</p>','合并',()=>{
    checkpoint()
    const a=lengthOf(s),b=lengthOf(next)
    s.text=[s.text,next.text].filter(Boolean).join('\n')
    s.refs=[...new Set([...s.refs,...next.refs,next.voiceId,next.musicId].filter(Boolean))]
    s.scenes.push(...next.scenes)
    s.notes=[s.notes,next.notes].filter(Boolean).join('\n')
    if (s.cues?.length && next.cues?.length && next.start>=s.start) {
      s.cues.push(...next.cues); setTimes(s)
    } else {
      delete s.cues
      if(s.start==null||next.start==null||next.start<s.start) s.start=s.end=null
      else s.end=Math.max(s.end,next.end)
    }
    s.duration=a&&b?round(a+b):null
    project.segments.splice(i+1,1);opened.delete(next.id);refresh(s.id)
  })
}
function seconds(raw) {
  if(!raw?.trim()) return null
  const parts=raw.trim().replaceAll('：',':').split(':')
  if (parts.length>3 || parts.some((p,i)=>!/^\d+(\.\d{1,3})?$/.test(p) || (i>0 && Number(p)>=60))) throw Error('时间请填写秒数，或使用 00:32.500 格式。')
  const n=round(parts.reduce((t,p)=>t*60+Number(p),0))
  if (!Number.isFinite(n)) throw Error('时间超出范围')
  return n
}
const durationField = d=>field('时长（秒）','duration',d,'自动',0,'type="number" min="0.001" step="0.001"')
const audioOptions=global=>[[ '',global?'不指定音频':'沿用全片音频'],...project.assets.filter(a=>a.kind==='audio').map(a=>[a.id,a.name])]
function audioField(key,v,global) {
  const label=key==='voiceId'?'配音文件':'背景音乐'
  return `<div class="sound">${select(label,key,v,audioOptions(global))}${ib('soundUpload','upload','上传'+label,'outline',`data-key="${key}"`)}</div>`
}
function refsField(label,refs) {
  return `<div class="ref-head"><strong>${label}</strong><div class="spacer"></div>${button('moreRefs','upload','上传','inline accent')}</div>
    <div class="choices">${choices(refs)}</div>`
}
function choices(refs) {
  return project.assets.map(a=>`<label class="choice" title="${esc(a.name)}"><input type="checkbox" name="refs" value="${a.id}" ${refs.includes(a.id)?'checked':''}>
    <div class="tile-image">${thumb(a)}</div><span class="truncate">${esc(a.name)}</span></label>`).join('')||'<p class="note">请上传素材，添加后可在这里多选。</p>'
}
const selectedRefs=()=>$$('.choice input:checked').map(input=>input.value)
function settings(s) {
  const v=s||project.settings
  const header=s?field('段落标题','title',s.title,'输入段落标题')+
    `<div class="fields three">${field('原片起点','start',s.start==null?'':time(s.start),'00:00')+field('原片终点','end',s.end==null?'':time(s.end),'00:15')+durationField(s.duration)}</div>
    <small>起止时间用于截取全片配音，优先于手填时长。均留空则按分镜计算。</small>
    ${s.cues?.length?'<label class="detach"><input type="checkbox" name="detach"> 解除逐行字幕时间码，保留文案</label>':''}`:
    `<div class="fields">${field('视频名称','title',project.title,'项目名称',0,'required maxlength="100"')+
    select('视频比例','ratio',v.ratio,['16:9','9:16','1:1','4:3','3:4','2.35:1'].map(x=>[x,x]))}</div>
    <div class="fields">${field('视频主题','topic',v.topic)+field('目标观众','audience',v.audience)}</div>`
  dialog(s?'段落设置':'全片设置',header+
    field('画面风格','style',v.style,s?'沿用全片风格':'描述色调、氛围和视觉参考',2)+
    refsField(s?'段落素材':'风格参考 · 配图或 Demo',v.refs)+
    `<div class="fields">${audioField('voiceId',v.voiceId,!s)+audioField('musicId',v.musicId,!s)}</div>
    <div class="fields">${field('配音要求','voice',v.voice,s?'沿用全片要求':'声线、语速、情绪')+field('音乐要求','music',v.music,s?'沿用全片要求':'风格、节奏、音量')}</div>`+
    (s?'':field('字幕样式','subtitle',v.subtitle,'字体、位置、颜色'))+field('其他要求','notes',v.notes,'补充要求与注意事项',2),
    '保存设置',d=>{
      d.refs=selectedRefs()
      if(s) {
        d.start=seconds(d.start);d.end=seconds(d.end);d.duration=seconds(d.duration)
        if ((d.start!=null || d.end!=null) && !(d.start!=null && d.end>d.start)) throw Error('请填写完整的起止时间，终点须晚于起点。')
        if(s.cues?.length && !d.detach && (s.start!==d.start||s.end!==d.end)) throw Error('如需手动修改起止时间，请先勾选解除逐行字幕时间码。')
      }
      checkpoint()
      if(s && d.detach) delete s.cues
      delete d.detach
      if(!s) {
        project.title=d.title.trim()||'未命名视频'
        byId(library.projects,project.id).title=project.title
        delete d.title
      }
      Object.assign(v,d);draw();changed()
    },true)
}
function shotDialog(s,m,refsOnly=false,refs=[]) {
  const v=m||{id:uid(),refs}
  const title=m?'第 '+pad(s.scenes.indexOf(m)+1)+' 幕':'添加一幕'
  const body=refsOnly?'':field('画面建议','visual',v.visual,'描述这一幕要呈现的内容',2,'autofocus')+
    field('对应文案','text',v.text,'本幕对应的旁白片段')+
    `<div class="fields three">${durationField(v.duration)+field('动效与运镜','motion',v.motion,'如 缓慢推进')+field('转场建议','transition',v.transition,'如 淡入')}</div>`+
    field('屏幕文字','caption',v.caption,'画面上额外显示的文字')+field('补充要求','notes',v.notes,'本幕其他要求')
  dialog(title,body+refsField('关联素材 · 可多选',v.refs),m?'保存':'添加一幕',d=>{
    d.refs=selectedRefs()
    if(!refsOnly) d.duration=seconds(d.duration)
    checkpoint();Object.assign(v,d)
    if(!m) s.scenes.push(v)
    refresh(s.id)
  },true)
}


async function copy(text,label='已复制') {
  try {await navigator.clipboard.writeText(text);notify(label)}
  catch {dialog('请手动复制',field('制作文案','copy',text,'',14,'readonly'),'',null,true);modal.querySelector('textarea').select()}
}
function briefHTML(text) {
  return text.trim().split('\n\n').map(block=>{
    const heading=block.match(/^(#{1,3}) (.+)$/)
    if(heading) {
      const tag='h'+(heading[1].length+1)
      return `<${tag}>${esc(heading[2])}</${tag}>`
    }
    const lines=block.split('\n')
    if(lines.every(l=>l.startsWith('- ') && l.includes('｜'))) {
      return '<dl>'+lines.map(l=>{
        const k=l.indexOf('｜')
        return `<dt>${esc(l.slice(2,k))}</dt><dd>${esc(l.slice(k+1))}</dd>`
      }).join('')+'</dl>'
    }
    return `<p>${esc(block)}</p>`
  }).join('')
}
async function preview(s,m,show=false) {
  const text=render(project,s?.id,m?.id)
  if (s && !show) return copy(text,m?'已复制单幕提示词':'已复制本段制作文案')
  const download=s?button('exportSeg','download','导出本段','tinted','',`data-seg="${s.id}"`):button('export','download','导出全部','tinted')
  dialog(s?'预览本段文案':'预览制作文案',`<div id="brief">${briefHTML(text)}</div>`,'复制文案',()=>copy(text,'已复制制作文案'),true,download)
}
async function exportZip(s) {
  if (s && project.settings.voiceId && !s.voiceId && (s.start==null||!(s.end>s.start))) {
    settings(s);notify('请填写原片起止时间，或选择本段独立配音。',true);return
  }
  const buttons=$$('[data-action="export"],[data-action="exportSeg"]')
  buttons.forEach(b=>b.disabled=true)
  notify('正在整理制作文案与素材…')
  try {
    await flush()
    const snapshot=structuredClone(project)
    const zip=await makeZip(snapshot,s?.id,id=>assetFile(snapshot.id,id))
    const url=URL.createObjectURL(zip)
    const a=document.createElement('a')
    const title=s?snapshot.title+'_'+(s.title||'本段'):snapshot.title
    a.href=url;a.download=title.replace(/[\\/:*?"<>|]/g,'_').slice(0,100)+'.zip'
    document.body.append(a);a.click();a.remove()
    setTimeout(()=>URL.revokeObjectURL(url),60000)
    notify('素材包已生成，正在下载')
  } finally {buttons.forEach(b=>b.disabled=false)}
}
function viewAsset(a) {
  const url=mediaURL(a.id)
  if(!url) throw Error('素材文件不可用，请重新关联。')
  const tag=a.kind==='image'?'img':a.kind
  dialog(a.name,`<div class="media"><${tag} src="${url}" controls></${tag}></div><p class="note">可在分镜中选择此素材，或直接拖到分镜画面上。</p>`,'',null,true,
    active?button('fromAsset','plus','添加到当前段落的新一幕','tinted','',`data-asset="${a.id}"`):'')
}
function openUpload(callback=null,audioOnly=false) {
  uploadCallback=callback
  const input=$('#mediaInput')
  input.accept=audioOnly?'audio/*':'image/*,video/*,audio/*'
  input.multiple=!audioOnly;input.click()
}
async function upload(files,callback) {
  if (uploading) throw Error('请等待当前素材上传完成。')
  uploading=true
  try {await sendFiles(files,callback)}
  finally {uploading=false}
}
async function sendFiles(files,callback) {
  const p=project
  const result=[]
  const problems=[]
  for (const file of files) {
    if(p!==project) break
    notify('正在导入 '+file.name)
    try {
      const item=await addAsset(p.id,file)
      if (p!==project) break
      urls.set(item.id,URL.createObjectURL(file))
      result.push(item)
      project.assets.unshift(item)
      changed()
    } catch (e) {problems.push(file.name+' · '+e.message)}
  }
  if (result.length && p===project) {
    search='';filter='all';drawLibrary()
    callback?.(result)
    await flush()
    notify('已添加 '+result.length+' 个素材')
  }
  if (problems.length) throw Error(problems.join('\n'))
}
$('#mediaInput').onchange=e=>{
  const files=[...e.target.files];e.target.value=''
  if(files.length) upload(files,uploadCallback).catch(fail)
}
$('#docInput').onchange=e=>{
  const file=e.target.files[0];e.target.value=''
  if(file) docCallback(file).catch(fail)
}
function popup(target,s,m) {
  const list=m?s.scenes:project.segments
  const i=list.indexOf(m||s)
  const actions=[
    ...(m?[['editShot','edit','编辑分镜'],['copyShot','copy','复制提示词']]:[['rename','edit','修改标题'],['segSettings','settings','段落设置'],['previewSeg','eye','预览本段文案'],['exportSeg','download','导出本段']]),
    ['clone','copy',m?'复制一幕':'复制段落'],
    ...(i>0?[['moveUp','up','向上移动']]:[]),
    ...(i<list.length-1?[['moveDown','down','向下移动'],...(!m?[['merge','merge','合并下一段']]:[])]:[]),
    ['remove','trash',m?'删除这一幕':'删除段落']
  ]
  menu.dataset.seg=s.id;menu.dataset.scene=m?.id||''
  menu.dataset.scroll=main.scrollTop
  menu.innerHTML=actions.map(([k,ic,t])=>button(k,ic,t,k==='remove'?'error':'')).join('')
  const r=target.getBoundingClientRect()
  menu.hidden=false
  menu.style.left=Math.max(8,r.right-menu.offsetWidth)+'px'
  menu.style.top=(r.bottom+menu.offsetHeight+8>innerHeight?Math.max(8,r.top-menu.offsetHeight):r.bottom+4)+'px'
}
function reorder(list,i,j) {
  if(i===j||i<0||j<0||j>=list.length) return
  checkpoint()
  list.splice(j,0,list.splice(i,1)[0])
}
function removeItem(s,m) {
  dialog(m?'删除这一幕？':'删除整个段落？','<p>删除后可点击撤销恢复。关联的原文件仍保存在素材库中。</p>','确定删除',()=>{
    checkpoint()
    if(m) s.scenes.splice(s.scenes.indexOf(m),1)
    else {
      const i=project.segments.indexOf(s)
      project.segments.splice(i,1)
      opened.delete(s.id);s=project.segments[i]||project.segments[i-1]
    }
    refresh(s?.id)
  })
}
function addSegment() {
  checkpoint()
  const next=makeSegment()
  next.title='第 '+(project.segments.length+1)+' 段'
  project.segments.push(next);refresh(next.id,true)
  main.querySelector(`[data-seg="${next.id}"] textarea`).focus()
  dismiss()
}
async function act(el) {
  const action=el.dataset.action
  if(uploading && ['load','root','browserRoot','newProject','export','exportSeg','upload','moreRefs','soundUpload'].includes(action)) {
    throw Error('素材正在上传，请稍后操作。')
  }
  const id=el.closest('[data-seg]')?.dataset.seg
  const s=id && getSegment(id)
  const m=s && byId(s.scenes,el.closest('[data-scene]')?.dataset.scene)
  const list=m?s.scenes:project?.segments
  const i=list?.indexOf(m||s)
  if (!project && !['projects','root','browserRoot','newProject','load','close','dismiss'].includes(action)) return newProject()
  switch(action) {
    case 'close': return closeDialog()
    case 'save': return flush()
    case 'projects': return projects()
    case 'newProject': return newProject()
    case 'root': return switchRoot(chooseRoot)
    case 'browserRoot': return switchRoot(browserRoot)
    case 'load': return load(el.dataset.id)
    case 'undo': return historyStep(undo,redo)
    case 'redo': return historyStep(redo,undo)
    case 'nav': return document.body.classList.add('show-nav')
    case 'dismiss': return dismiss()
    case 'toggleLib':
      if(matchMedia('(max-width:1100px)').matches) document.body.classList.toggle('show-lib')
      else document.body.classList.toggle('lib-off')
      $$('.narration').forEach(fit)
      return
    case 'search': {
      const input=$('#search')
      input.hidden=!input.hidden
      if(input.hidden){input.value='';search='';fillGrid()} else input.focus()
      return
    }
    case 'filter': filter=el.dataset.key;drawLibrary();return
    case 'view': return viewAsset(getAsset(el.dataset.asset))
    case 'fromAsset': return shotDialog(getSegment(active),null,false,[el.dataset.asset])
    case 'upload': return openUpload()
    case 'moreRefs': {
      const box=modal.querySelector('.choices')
      return openUpload(items=>{if(box.isConnected) box.innerHTML=choices([...selectedRefs(),...items.map(a=>a.id)])})
    }
    case 'soundUpload': {
      const field=modal.querySelector(`[name="${el.dataset.key}"]`)
      return openUpload(([a])=>{
        if(!field.isConnected) return
        for(const select of modal.querySelectorAll('.sound select')) select.add(new Option(a.name,a.id))
        field.value=a.id
      },true)
    }
    case 'import': return importDialog()
    case 'docFile': return $('#docInput').click()
    case 'global': return settings(null)
    case 'segSettings': return settings(s)
    case 'preview': return preview()
    case 'previewSeg': return preview(s,null,true)
    case 'export': return exportZip()
    case 'copyShot': return preview(s,m)
    case 'copySeg': return preview(s)
    case 'exportSeg': return exportZip(s)
    case 'fold':
      opened=opened.size?new Set():new Set(project.segments.map(s=>s.id))
      drawEditor();return
    case 'jump':
      dismiss();opened.add(id);active=id;drawOutline();drawEditor();reveal(id);return
    case 'toggle':
      active=id
      if(opened.has(id)) opened.delete(id);else opened.add(id)
      drawOutline();drawEditor();return
    case 'newSeg': return addSegment()
    case 'split': return split(s)
    case 'rename': return editName(s)
    case 'addShot': return shotDialog(s)
    case 'editShot': return shotDialog(s,m)
    case 'shotRefs': return shotDialog(s,m,true)
    case 'shotMenu': case 'segMenu': return popup(el,s,m)
    case 'remove': return removeItem(s,m)
    case 'merge': return merge(s)
    case 'moveUp': case 'moveDown':
      reorder(list,i,action==='moveUp'?i-1:i+1);refresh(id,!m);return
    case 'clone': {
      checkpoint()
      const next=structuredClone(m||s)
      next.id=uid()
      if(!m) {
        next.title=(s.title||'段落')+' 副本'
        next.scenes.forEach(scene=>scene.id=uid())
      }
      list.splice(i+1,0,next);refresh(m?id:next.id,!m)
    }
  }
}
document.addEventListener('click',e=>{
  const el=e.target.closest('[data-action]')
  const justClosed=!menu.hidden && ['shotMenu','segMenu'].includes(el?.dataset.action) && menu.dataset.seg===el.closest('[data-seg]')?.dataset.seg && menu.dataset.scene===(el.closest('[data-scene]')?.dataset.scene||'')
  menu.hidden=true
  if(el && !justClosed) act(el).catch(fail)
})
document.addEventListener('keydown',e=>{
  if (modal.open) return
  if(e.key==='Escape') dismiss()
  if (!project || !(e.ctrlKey||e.metaKey)) return
  const key=e.key.toLowerCase()
  if(key==='s'){e.preventDefault();flush().catch(fail)}
  if(key==='enter' && e.target.matches('.narration') && !e.isComposing) {
    e.preventDefault()
    try {split(getSegment(e.target.closest('article').dataset.seg))} catch(error) {fail(error)}
  }
  if(e.target.matches('textarea,input')) return
  if(key==='z'||key==='y') {
    e.preventDefault()
    if(key==='y'||e.shiftKey) historyStep(redo,undo)
    else historyStep(undo,redo)
  }
})
main.addEventListener('scroll',()=>{
  if(Number(menu.dataset.scroll)!==main.scrollTop) menu.hidden=true
})
main.addEventListener('focusin',e=>{
  const card=e.target.closest('article')
  if(!card||card.dataset.seg===active) return
  active=card.dataset.seg
  main.querySelector('.current')?.classList.remove('current');card.classList.add('current');drawOutline()
})
main.addEventListener('focusout',()=>typing='')
document.addEventListener('input',e=>{
  const el=e.target
  if(el.id==='search'){search=el.value;fillGrid()}
  if(!el.matches('.narration')) return
  const s=getSegment(el.closest('[data-seg]').dataset.seg)
  checkpoint(s.id)
  s.text=el.value;assignCues(s);fit(el);changed()
})
let drag
document.addEventListener('dragstart',e=>{
  const el=e.target.closest('[draggable="true"]')
  if(!el) return
  drag={asset:el.dataset.asset,seg:el.closest('[data-seg]')?.dataset.seg,scene:el.closest('[data-scene]')?.dataset.scene}
  e.dataTransfer.setData('text/plain',drag.asset||drag.scene||drag.seg)
})
function clearDrop() {document.querySelector('.drop')?.classList.remove('drop')}
function dropZone(e) {
  if (modal.open || !project) return
  if(drag?.scene) return e.target.closest('.shot')
  if(drag?.seg) return e.target.closest('.nav-item')
  if(drag?.asset || e.dataTransfer.types.includes('Files')) return e.target.closest('.shot,.empty-shot,#library')
}
document.addEventListener('dragover',e=>{
  if(e.dataTransfer.types.includes('Files')||drag) e.preventDefault()
  const area=dropZone(e)
  if(!area?.classList.contains('drop')) {clearDrop();area?.classList.add('drop')}
})
document.addEventListener('dragend',()=>{clearDrop();drag=null})
document.addEventListener('dragleave',e=>{if(!e.relatedTarget) clearDrop()})
document.addEventListener('drop',e=>{
  const area=dropZone(e),data=drag
  if(!data && !e.dataTransfer.types.includes('Files')) return
  e.preventDefault();clearDrop();drag=null
  if(!area) return
  const s=getSegment(area.closest('[data-seg]')?.dataset.seg)
  const m=s && byId(s.scenes,area.dataset.scene)
  if(data?.seg) {
    if (data.scene) {
      if(s.id!==data.seg) return notify('请在同一段落内调整分镜顺序。')
      reorder(s.scenes,s.scenes.indexOf(byId(s.scenes,data.scene)),s.scenes.indexOf(m))
    } else reorder(project.segments,project.segments.indexOf(getSegment(data.seg)),project.segments.indexOf(s))
    refresh(data.seg)
    return
  }
  const attach=items=>{
    if(!s||!project.segments.includes(s)) return
    const refs=items.map(a=>a.id)
    if(m) {
      checkpoint()
      m.refs=[...new Set([...refs,...m.refs])]
      refresh(s.id);notify('已关联素材')
    } else shotDialog(s,null,false,refs)
  }
  if(data?.asset) attach([getAsset(data.asset)])
  else upload([...e.dataTransfer.files],attach).catch(fail)
})
async function start() {
  library=await listProjects()
  await load(library.lastId)
}
start().catch(e=>{main.innerHTML=`<div class="welcome"><h2>无法打开项目</h2><p>${esc(e.message)}</p>${library?button('projects','folder','项目管理','outline'):''}</div>`})

