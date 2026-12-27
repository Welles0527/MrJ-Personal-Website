const pad = n => String(n).padStart(2, '0')
const join = parts => parts.filter(Boolean).join('\n\n') + '\n'
const fields = items => Object.entries(items).filter(([, value]) => value)
  .map(([label, value]) => `- ${label}｜${value}`).join('\n')

function ms(value) {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return null
  const seconds = Number(value)
  const result = Math.round(seconds * 1000)
  return seconds >= 0 && Number.isSafeInteger(result) ? result : null
}

function time(value) {
  const hours = Math.floor(value / 3600000)
  const seconds = `${pad(Math.floor(value / 60000) % 60)}:${pad(Math.floor(value / 1000) % 60)}`
  const fraction = String(value % 1000).padStart(3, '0').replace(/0+$/, '')
  return (hours ? pad(hours) + ':' : '') + seconds + (fraction ? '.' + fraction : '')
}

function range(item) {
  const start = ms(item.start), end = ms(item.end)
  return start !== null && end > start ? [start, end] : null
}

function advance(start, duration) {
  return start !== null && duration && Number.isSafeInteger(start + duration) ? start + duration : null
}

function timing(start, duration) {
  if (!duration) return '时长由 AI 决定'
  const end = advance(start, duration)
  const span = end === null ? '' : `${time(start)}–${time(end)}，`
  return `${span}${duration / 1000} 秒`
}

function narration(segment, source) {
  const {cues, text = ''} = segment
  if (!source || !cues?.length || text !== cues.map(cue => cue.text).join('\n')) return text
  let first = Infinity, last = 0
  const lines = []
  for (const cue of cues) {
    const span = range(cue)
    if (!span || span[0] < source[0] || span[1] > source[1]) return text
    first = Math.min(first, span[0])
    last = Math.max(last, span[1])
    lines.push(`- [${time(span[0] - source[0])}–${time(span[1] - source[0])}] ${cue.text}`)
  }
  if (first !== source[0] || last !== source[1]) return text
  return '（括号中为段内字幕时间）\n\n' + lines.join('\n')
}

function filename(name) {
  let base = String(name || '').split(/[\\/]/).pop()
    .replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/^[ .]+|[ .]+$/g, '') || '素材'
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(base)) base = '_' + base
  const split = base.lastIndexOf('.') < 0 ? base.length : base.lastIndexOf('.')
  return [base.slice(0, split).slice(0, 120), base.slice(split, split + 16)]
}

// Allocate paths once in script order, so the preview and extracted filenames agree.
function mediaIndex(project, clipId) {
  const assets = new Map(project.assets.map(asset => [asset.id, asset]))
  const styles = new Set(project.settings.refs)
  const files = new Map(), used = new Set()
  const folders = {image: '图片', video: '视频', audio: '音频'}
  function path(id) {
    if (!id) return ''
    if (files.has(id)) return files.get(id)
    const asset = assets.get(id)
    if (!asset) throw new Error('项目中有找不到的素材，请检查素材关联。')
    const folder = id === clipId ? '音频' : styles.has(id) ? '风格参考' : folders[asset.kind] || '素材'
    const [stem, ext] = filename(id === clipId ? '本段配音.wav' : asset.name)
    let name = `${folder}/${stem}${ext}`
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${folder}/${stem}_${n}${ext}`
    used.add(name.toLowerCase())
    files.set(id, name)
    return name
  }
  if (clipId) path(clipId)
  const refs = item => Array.from(new Set(item.refs), path).join('、')
  return {assets, files, path, refs, clipId}
}

function adjacent(items, index) {
  const hints = []
  for (const [i, label] of [[index - 1, '承接'], [index + 1, '衔接']]) {
    const item = items[i]
    if (!item) continue
    const edge = item.scenes?.at(i < index ? -1 : 0) || item
    const detail = edge.visual || item.title || edge.caption
    if (detail) hints.push(`${label}「${detail}」`)
  }
  return hints.join('，')
}

function build(project, segmentId, sceneId, includePrompts) {
  const {settings, segments} = project
  const selected = Array.from(segments.entries()).filter(([, seg]) =>
    (!segmentId || seg.id === segmentId) && (!sceneId || seg.scenes?.some(scene => scene.id === sceneId)))
  if (!selected.length) throw new Error('没有可导出的内容，请检查所选段落或分镜。')
  const single = Boolean(segmentId || sceneId)
  const clipId = single && !selected[0][1].voiceId ? settings.voiceId : null
  const media = mediaIndex(project, clipId)
  const common = fields({
    主题: settings.topic, 目标观众: settings.audience, 画幅: settings.ratio,
    风格参考: media.refs(settings), 字幕样式: settings.subtitle, 全片要求: settings.notes
  })
  const title = project.title || '未命名视频'
  const scope = single ? `只制作第 ${pad(selected[0][0] + 1)} 段，前后段仅用于衔接。` : '请按以下段落顺序制作完整视频。'
  const directive = '保留已提供的旁白原文，按标注使用素材。未指定的创作细节由 AI 根据上下文决定。'
  const task = [`# 视频制作任务｜${title}`, scope + directive, common]
  const prompts = []
  let elapsed = 0
  for (const [index, seg] of selected) {
    const scenes = seg.scenes || []
    const lengths = scenes.map(s => ms(s.duration))
    const source = range(seg)
    let duration = source ? source[1] - source[0] : ms(seg.duration)
    const total = lengths.reduce(advance, 0)
    if (!duration) duration = total
    if (lengths.length === 1 && !lengths[0]) lengths[0] = duration
    const name = `第 ${pad(index + 1)} 段` + (seg.title ? ` · ${seg.title}` : '')
    const when = `成片时间｜${timing(elapsed, duration)}`
    elapsed = advance(elapsed, duration)
    let origin = source ? `${time(source[0])}–${time(source[1])}` : ''
    if (clipId && !source) origin = '请先设置起止时间或提供独立配音，才能导出本段配音。'
    const options = fields({
      原片时间: origin, 画面风格: seg.style || settings.style,
      配音要求: seg.voice || settings.voice, 配音文件: media.path(seg.voiceId || settings.voiceId),
      音乐要求: seg.music || settings.music, 背景音乐: media.path(seg.musicId || settings.musicId),
      段落素材: media.refs(seg), 补充要求: seg.notes, 段落衔接: single && adjacent(segments, index)
    })
    const text = narration(seg, source)
    task.push(`## ${name}`, when, options, text && `旁白原文\n\n${text}`)
    if (!scenes.length) task.push('请根据本段内容自行设计分镜。')
    else if (duration && total && total !== duration) {
      task.push(`各幕时长合计 ${total / 1000} 秒，请按本段总时长调整。`)
    }
    let offset = 0
    for (const [pos, scene] of scenes.entries()) {
      const span = timing(offset, lengths[pos])
      offset = advance(offset, lengths[pos])
      const refs = media.refs(scene)
      if (sceneId && scene.id !== sceneId) continue
      const shot = `第 ${pad(pos + 1)} 幕`
      const details = fields({
        对应文案: scene.text, 画面: scene.visual, 画面素材: refs, 动效与运镜: scene.motion,
        转场: scene.transition, 屏幕文字: scene.caption, 补充要求: scene.notes
      })
      task.push(`### ${shot}｜段内 ${span}`, details)
      if (includePrompts) prompts.push(join([
        `# ${title}｜${name} · ${shot}`, '只生成这一幕。其他画面仅用于衔接。' + directive,
        `段内时间｜${span}`, common, options,
        text && !scene.text && `本段旁白仅供理解上下文，无需在一幕内读完。\n\n${text}`,
        details, fields({镜头衔接: adjacent(scenes, pos)})
      ]))
    }
  }
  return {task: join(task), prompts: prompts.join('\n---\n\n'), media, segment: selected[0][1]}
}

export function render(project, segmentId, sceneId) {
  const {task, prompts} = build(project, segmentId, sceneId, Boolean(sceneId))
  return sceneId ? prompts : task
}

// Decode only the inherited voice track. Never substitute the whole file for a failed cut.
async function trimVoice(blob, span) {
  if (!span) throw new Error('请设置有效的配音起止时间，或上传本段独立配音。')
  let audio
  try {
    const input = await blob.arrayBuffer()
    const header = new DataView(input)
    // Use native PCM timing for WAV files and 48 kHz for other browser codecs.
    const wav = header.byteLength >= 28 && header.getUint32(0) === 0x52494646 &&
      header.getUint32(8) === 0x57415645 && header.getUint32(12) === 0x666d7420
    const rate = wav ? header.getUint32(24, true) : 48000
    const context = new OfflineAudioContext(1, 1, rate >= 8000 && rate <= 96000 ? rate : 48000)
    audio = await context.decodeAudioData(input)
  } catch {
    throw new Error('浏览器无法解码全片配音，请改用 WAV、MP3 或上传本段独立配音。')
  }
  const rate = audio.sampleRate
  const [start, end] = span.map(t => Math.round(t * rate / 1000))
  if (end <= start || end > audio.length) throw new Error('所选时间超出全片配音范围，请检查起止时间。')
  const channels = Array.from({length: audio.numberOfChannels}, (_, i) => audio.getChannelData(i))
  const stride = channels.length * 2
  const bytes = (end - start) * stride
  if (bytes + 44 >= 0xffffffff) throw new Error('截取的配音过大，请缩短选取范围。')
  const header = new DataView(new ArrayBuffer(44))
  header.setUint32(0, 0x52494646) // RIFF
  header.setUint32(4, 36 + bytes, true)
  header.setUint32(8, 0x57415645) // WAVE
  header.setUint32(12, 0x666d7420) // fmt
  header.setUint32(16, 16, true)
  header.setUint16(20, 1, true)
  header.setUint16(22, channels.length, true)
  header.setUint32(24, rate, true)
  header.setUint32(28, rate * stride, true)
  header.setUint16(32, stride, true)
  header.setUint16(34, 16, true)
  header.setUint32(36, 0x64617461) // data
  header.setUint32(40, bytes, true)
  const parts = [header]
  for (let first = start; first < end; first += 65536) {
    const next = Math.min(end, first + 65536)
    const pcm = new DataView(new ArrayBuffer((next - first) * stride))
    let p = 0
    for (let i = first; i < next; i++) {
      for (const channel of channels) {
        const sample = Math.round(channel[i] * 32768)
        pcm.setInt16(p, Math.max(-32768, Math.min(32767, sample)), true)
        p += 2
      }
    }
    parts.push(new Blob([pcm]))
  }
  return new Blob(parts, {type: 'audio/wav'})
}

const crcTable = Uint32Array.from({length: 256}, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0)
  return n
})

async function crc32(blob) {
  let crc = 0xffffffff
  const chunk = 1024 * 1024
  for (let p = 0; p < blob.size; p += chunk) {
    const data = new Uint8Array(await blob.slice(p, p + chunk).arrayBuffer())
    for (let i = 0; i < data.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ data[i]) & 255]
  }
  return (crc ^ 0xffffffff) >>> 0
}

// ZIP32, stored entries. Keep source blobs intact and read only a chunk at a time for CRC.
async function zip(entries) {
  if (entries.length >= 65535) throw new Error('素材数量过多，请分段导出。')
  const encoder = new TextEncoder()
  const files = entries.map(([name, blob]) => ({name: encoder.encode(name), blob}))
  const size = files.reduce((n, file) => n + 76 + 2 * file.name.length + file.blob.size, 22)
  if (size >= 0xffffffff) throw new Error('素材包达到 4 GB，请分段导出或减少素材。')
  const now = new Date()
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  const clock = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
  const parts = [], directory = []
  let offset = 0
  for (const {name, blob} of files) {
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)
    local.setUint16(6, 0x800, true) // UTF-8 filenames
    local.setUint16(10, clock, true)
    local.setUint16(12, date, true)
    local.setUint32(14, await crc32(blob), true)
    local.setUint32(18, blob.size, true)
    local.setUint32(22, blob.size, true)
    local.setUint16(26, name.length, true)
    parts.push(local, name, blob)
    const record = new DataView(new ArrayBuffer(46))
    record.setUint32(0, 0x02014b50, true)
    record.setUint16(4, 20, true)
    new Uint8Array(record.buffer, 6, 26).set(new Uint8Array(local.buffer, 4))
    record.setUint32(42, offset, true)
    directory.push(record, name)
    offset += 30 + name.length + blob.size
  }
  const footer = new DataView(new ArrayBuffer(22))
  footer.setUint32(0, 0x06054b50, true)
  footer.setUint16(8, files.length, true)
  footer.setUint16(10, files.length, true)
  footer.setUint32(12, size - offset - 22, true)
  footer.setUint32(16, offset, true)
  return new Blob(parts.concat(directory, footer), {type: 'application/zip'})
}

export async function makeZip(project, segmentId, assetFile) {
  const {task, prompts, media, segment} = build(project, segmentId, null, true)
  const entries = [
    ['视频制作任务.md', new Blob([task])],
    ['视频制作任务.txt', new Blob([task.replace(/^#{1,3} /gm, '')])],
    ['分镜提示词.md', new Blob([prompts || '请根据视频制作任务中的内容自行设计分镜。\n'])]
  ]
  for (const [id, name] of media.files) {
    let blob
    try {
      blob = await assetFile(id)
      if (!(blob instanceof Blob)) throw new Error()
    } catch {
      throw new Error(`缺少素材「${media.assets.get(id).name}」，请重新关联。`)
    }
    if (id === media.clipId) blob = await trimVoice(blob, range(segment))
    entries.push([name, blob])
  }
  try {
    return await zip(entries)
  } catch (error) {
    if (error instanceof DOMException) throw new Error('读取素材失败，请检查本地文件或分段导出。')
    throw error
  }
}
