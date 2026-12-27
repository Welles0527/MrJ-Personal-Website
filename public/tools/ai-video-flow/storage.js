// Browser projects and directory-backed projects share the same manifest format.
const media = {
  image: 'jpg jpeg png webp gif svg avif bmp tif tiff heic',
  audio: 'mp3 wav m4a aac flac ogg opus aiff wma oga',
  video: 'mp4 mov webm m4v mkv avi mpeg mpg wmv ogv ts'
}
const readWrite = {mode:'readwrite'}
let dbPromise, directory = null, single = false

function database() {
  if (!dbPromise) dbPromise = new Promise((resolve,reject)=>{
    const request = indexedDB.open('magicj-ai-video-flow',1)
    request.onupgradeneeded = ()=>{
      for (const name of ['projects','assets','prefs']) request.result.createObjectStore(name)
    }
    request.onsuccess = ()=>resolve(request.result)
    request.onerror = ()=>reject(Error('无法打开本地存储，请允许此网站保存数据。'))
  })
  return dbPromise
}

async function transaction(names,mode,run) {
  const db = await database()
  return new Promise((resolve,reject)=>{
    const tx = db.transaction(names,mode)
    const result = run(name=>tx.objectStore(name))
    tx.oncomplete = ()=>resolve(result?.result)
    tx.onabort = ()=>reject(Error(tx.error?.name==='QuotaExceededError'
      ? '浏览器存储空间不足，请释放空间后重试。' : '无法读写浏览器存储，请检查网站存储权限。'))
  })
}
const get = (name,key)=>transaction(name,'readonly',store=>store(name).get(key))
const remember = (key,value)=>transaction('prefs','readwrite',store=>store('prefs').put(value,key))
const validId = id=>typeof id==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id)
const ext = name=>name.split('.').pop().toLowerCase()
const kindFor = name=>Object.keys(media).find(k=>media[k].split(' ').includes(ext(name)))

function check(p,id) {
  if (!validId(id) || p?.id!==id || typeof p.title!=='string' || !p.settings ||
      !Array.isArray(p.assets) || !Array.isArray(p.segments) ||
      p.assets.some(a=>!validId(a.id) || typeof a.name!=='string' || kindFor(a.name)!==a.kind) ||
      p.segments.some(s=>!validId(s.id) || !Array.isArray(s.scenes) ||
        s.scenes.some(m=>!validId(m.id) || !Array.isArray(m.refs)))) {
    throw Error('项目文件不完整或格式不符，请检查 project.json 和项目文件夹名称。')
  }
  return p
}

async function sample(name) {
  const response = await fetch(new URL('./demo/'+name,import.meta.url))
  if (!response.ok) throw Error('无法读取示例项目。')
  return response
}

async function seedBrowser() {
  if (await get('prefs','seeded')) return
  let project, files
  try {
    project = check(await (await sample('project.json')).json(),'coast')
    files = await Promise.all(project.assets.map(async a=>{
      const blob = await (await sample(a.id+'.jpg')).blob()
      return new File([blob],a.name,{type:blob.type})
    }))
  } catch {
    // An unavailable example should not prevent opening the user's own work.
    return
  }
  await transaction(['projects','assets','prefs'],'readwrite',store=>{
    const prior = store('projects').get(project.id)
    prior.onsuccess = ()=>{
      if (!prior.result) {
        store('projects').add(project,project.id)
        project.assets.forEach((a,i)=>store('assets').add(files[i],[project.id,a.id]))
      }
      store('prefs').put(true,'seeded')
    }
  })
}

async function readFolder(folder) {
  const handle = await folder.getFileHandle('project.json')
  const file = await handle.getFile()
  if (file.size>32*1024*1024) throw Error('项目文件过大。')
  return check(JSON.parse(await file.text()),folder.name)
}

async function folderFor(id) {
  if (!validId(id) || (single && id!==directory.name)) throw Error('无效的项目编号。')
  return single ? directory : directory.getDirectoryHandle(id)
}

async function folderList(root) {
  const projects = []
  async function collect(folder) {
    const {id,title} = await readFolder(folder)
    projects.push({id,title})
  }
  try {
    await collect(root)
    return {projects,single:true}
  } catch (e) {
    if (e.name!=='NotFoundError') throw Error('请选择有效的项目文件夹或存放多个项目的上级目录。')
  }
  for await (const folder of root.values()) {
    if (folder.kind!=='directory' || !validId(folder.name)) continue
    try { await collect(folder) }
    catch (e) {
      if (e.name==='NotAllowedError') throw e
      // Skip unrelated subdirectories, including other applications' manifests.
    }
  }
  return {projects,single:false}
}

function listing(projects,lastId) {
  const root = directory ? '本地文件夹 · '+directory.name : '当前浏览器 · 本机存储'
  projects.sort((a,b)=>a.title.localeCompare(b.title,'zh-CN'))
  return {root,projects,lastId:projects.some(p=>p.id===lastId)?lastId:projects[0]?.id||null}
}

async function openBrowser() {
  await seedBrowser()
  const all = await transaction('projects','readonly',store=>store('projects').getAll())
  const last = await get('prefs','browserLast')
  directory = null
  single = false
  return listing(all.map(({id,title})=>({id,title})),last)
}

export async function listProjects() {
  const root = await get('prefs','directory')
  if (root && window.showDirectoryPicker) {
    try {
      if (await root.queryPermission(readWrite)==='granted') {
        const info = await folderList(root)
        directory = root
        single = info.single
        return listing(info.projects,await get('prefs','folderLast'))
      }
    } catch {
      // Folder was moved or access expired. The picker can reauthorize it.
    }
  }
  return openBrowser()
}

export async function browserRoot() {
  await remember('directory',null)
  return openBrowser()
}

export async function chooseRoot() {
  if (!window.showDirectoryPicker) throw Error('当前环境仅支持浏览器存储。请用桌面版 Chrome 或 Edge 在独立窗口打开后选择文件夹。')
  try {
    const root = await window.showDirectoryPicker({...readWrite,id:'ai-video-flow'})
    const info = await folderList(root)
    await remember('directory',root)
    directory = root
    single = info.single
    return listing(info.projects,await get('prefs','folderLast'))
  } catch (e) {
    if (e.name==='AbortError') throw new DOMException('已取消选择文件夹','AbortError')
    if (e instanceof DOMException) throw Error('无法打开文件夹，请在独立窗口中重试并允许读写文件。')
    throw e
  }
}

export async function loadProject(id) {
  const project = directory ? await readFolder(await folderFor(id)) : check(await get('projects',id),id)
  await remember(directory?'folderLast':'browserLast',id)
  return project
}

async function writeFile(folder,name,data,create) {
  if (create) {
    try {
      await folder.getFileHandle(name)
      throw Error('同名文件已存在，请重新添加。')
    } catch (e) { if (e.name!=='NotFoundError') throw e }
  }
  const handle = await folder.getFileHandle(name,{create})
  const stream = await handle.createWritable()
  try {
    await stream.write(data)
    await stream.close()
  } catch (e) {
    await stream.abort().catch(()=>{})
    throw Error('保存失败，请检查磁盘容量和文件夹写入权限。')
  }
}

export async function saveProject(project,create=false) {
  const p = check(structuredClone(project),project.id)
  if (!directory) {
    await transaction('projects','readwrite',store=>create
      ? store('projects').add(p,p.id) : store('projects').put(p,p.id))
  } else {
    if (create && single) throw Error('当前打开的是单个项目，请先选择上级目录，再新建项目。')
    if (create) {
      try {
        await folderFor(p.id)
        throw Error('同名项目文件夹已存在。')
      } catch (e) { if (e.name!=='NotFoundError') throw e }
    }
    const folder = create ? await directory.getDirectoryHandle(p.id,{create:true}) : await folderFor(p.id)
    if (!create) await readFolder(folder)
    await writeFile(folder,'project.json',JSON.stringify(p),create)
  }
  return p
}

export async function addAsset(projectId,file) {
  const kind = kindFor(file.name)
  if (!kind || !file.size || !validId(projectId)) throw Error('请添加非空的图片、音频或视频文件。')
  const id = crypto.randomUUID()
  if (directory) {
    const folder = await folderFor(projectId)
    const assets = await folder.getDirectoryHandle('assets',{create:true})
    await writeFile(assets,id+'.'+ext(file.name),file,true)
  } else {
    await transaction('assets','readwrite',store=>store('assets').add(file,[projectId,id]))
  }
  return {id,kind,name:file.name}
}

export async function assetFile(projectId,assetId) {
  if (!validId(projectId) || !validId(assetId)) throw Error('无效的素材编号。')
  if (!directory) {
    const file = await get('assets',[projectId,assetId])
    if (file) return file
  } else {
    const folder = await folderFor(projectId)
    const assets = await folder.getDirectoryHandle('assets')
    for await (const handle of assets.values()) {
      if (handle.kind==='file' && handle.name.startsWith(assetId+'.') && kindFor(handle.name)) return handle.getFile()
    }
  }
  throw Error('找不到素材，请检查本地文件或重新上传。')
}
