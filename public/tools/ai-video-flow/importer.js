// Import files locally. Subtitle cues retain source times in seconds.
function decode(bytes) {
  const bom = bytes[0] * 256 + bytes[1]
  const encodings = bom === 0xfffe ? ['utf-16le'] : bom === 0xfeff ? ['utf-16be'] : ['utf-8', 'gb18030', 'big5']
  for (const encoding of encodings) {
    try {
      const text = new TextDecoder(encoding, {fatal: true}).decode(bytes)
      if (!text.includes('\0')) return text
    } catch { /* Try the next encoding. */ }
  }
  throw Error('无法识别文案编码，请另存为 UTF-8 后导入。')
}

const invalidWord = '无法读取 Word 正文，请检查文件是否损坏或加密。'

async function inflate(packed, size) {
  if (!window.DecompressionStream) throw Error('此浏览器不支持解压 Word 文档，请使用新版浏览器或粘贴正文。')
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
  // Enforce the limit on actual output even if the ZIP metadata is incorrect.
  const bytes = new Uint8Array(size)
  let offset = 0
  while (true) {
    const {done, value} = await reader.read()
    if (done) break
    if (offset + value.length > size) {
      await reader.cancel()
      throw Error(invalidWord)
    }
    bytes.set(value, offset)
    offset += value.length
  }
  if (offset !== size) throw Error(invalidWord)
  return bytes
}

async function wordPart(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const u16 = pos => view.getUint16(pos, true)
  const u32 = pos => view.getUint32(pos, true)
  // Use the ZIP central directory so entries with a trailing data descriptor also work.
  let end = bytes.length - 22
  const first = Math.max(0, end - 65535)
  while (end >= first && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) end--
  if (end < first) throw Error(invalidWord)
  let at = u32(end + 16)
  const name = 'word/document.xml'
  for (let i = 0; i < u16(end + 10); i++) {
    if (at + 46 > end || u32(at) !== 0x02014b50) throw Error(invalidWord)
    const length = u16(at + 28)
    if (length === name.length && new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + length)) === name) {
      const method = u16(at + 10)
      const size = u32(at + 24)
      const header = u32(at + 42)
      if (u16(at + 8) & 1 || u32(header) !== 0x04034b50) throw Error(invalidWord)
      if (size > 8 * 1024 * 1024) throw Error('Word 正文过大，请分成多个文档导入。')
      if (method !== 0 && method !== 8) throw Error('不支持这种 Word 压缩格式，请重新另存为 DOCX。')
      const from = header + 30 + u16(header + 26) + u16(header + 28)
      const to = from + u32(at + 20)
      if (to > u32(end + 16)) throw Error(invalidWord)
      const packed = bytes.subarray(from, to)
      const xml = method === 8 ? await inflate(packed, size) : packed
      if (xml.length !== size) throw Error(invalidWord)
      let crc = -1
      for (const byte of xml) {
        crc ^= byte
        for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
      }
      if ((~crc >>> 0) !== u32(at + 16)) throw Error(invalidWord)
      return decode(xml)
    }
    at += 46 + length + u16(at + 30) + u16(at + 32)
  }
  throw Error(invalidWord)
}

async function wordText(bytes) {
  const source = await wordPart(bytes).catch(error => {
    if (error.name === 'Error') throw error
    throw Error(invalidWord)
  })
  if (source.includes('<!DOCTYPE')) throw Error('不支持包含自定义文档类型声明的 Word 文件。')
  const doc = new DOMParser().parseFromString(source, 'application/xml')
  const root = doc.documentElement
  if (root.localName !== 'document' || doc.querySelector('parsererror')) throw Error(invalidWord)
  const parts = []
  for (const node of doc.getElementsByTagNameNS(root.namespaceURI, '*')) {
    if (node.localName === 't') parts.push(node.textContent)
    else if (node.localName === 'tab') parts.push('\t')
    else if (['p', 'br', 'cr'].includes(node.localName)) parts.push('\n')
  }
  return parts.join('')
}

const stamp = /(?:\d{1,6}:)?[0-5]\d:[0-5]\d(?:[,.]\d{1,3})?/.source
const timing = new RegExp('^(' + stamp + ')\\s*-->\\s*(' + stamp + ')(?:\\s+.*)?$')
const markup = /<\/?(?:i|b|u|font|c|v|ruby|rt|lang)(?:[.\s][^<>]*)?>|<\d[\d:.,]*>|\{\\[^{}]*\}/gi

function seconds(stamp) {
  const [h, m, s] = ('0:' + stamp.replace(',', '.')).split(':').slice(-3).map(Number)
  return h * 3600 + m * 60 + s
}

function subtitles(text) {
  const cues = []
  const decoder = document.createElement('textarea')
  for (const [index, block] of text.split(/\n[ \t]*\n+/).entries()) {
    const lines = block.trim().split('\n')
    if (!lines[0] || /^(NOTE|STYLE|REGION)(?:\s|$)/.test(lines[0])) continue
    if (!index && /^WEBVTT(?:\s|$)/.test(lines[0])) {
      if (lines.length === 1 || !block.includes('-->')) continue
      lines.shift()
    }
    if (lines.length > 1 && !lines[0].includes('-->')) lines.shift()
    const range = timing.exec(lines.shift().trim())
    if (!range || lines.some(line => timing.test(line.trim()))) {
      throw Error('字幕第 ' + (index + 1) + ' 块时间码格式错误，请检查时间码及块间空行。')
    }
    const start = seconds(range[1]), end = seconds(range[2])
    if (end <= start) throw Error('字幕结束时间需晚于开始时间，请检查 ' + range[1] + '。')
    const body = lines.join(' ').replace(markup, '')
    // Only decode character references. Never parse a subtitle as HTML markup.
    decoder.innerHTML = body.replaceAll('<', '&lt;')
    const clean = decoder.value.trim().replace(/\s+/g, ' ')
    if (clean) cues.push({text: clean, start, end})
  }
  return cues
}

export async function parseDocument(file) {
  if (file.size > 32 * 1024 * 1024) throw Error('文案文件超过 32 MB，请分批导入。')
  const ext = file.name.split('.').pop().toLowerCase()
  if (!['txt', 'md', 'markdown', 'docx', 'srt', 'vtt'].includes(ext)) {
    throw Error('请选择 TXT、Markdown、DOCX、SRT 或 VTT 文件。')
  }
  const bytes = new Uint8Array(await file.arrayBuffer())
  let text = ext === 'docx' ? await wordText(bytes) : decode(bytes)
  text = text.replace(/\r\n?/g, '\n').trim()
  if (text.length > 1_000_000) throw Error('文案超过 100 万字，请分批导入。')
  const cues = ['srt', 'vtt'].includes(ext) ? subtitles(text) : []
  if (ext === 'srt' || ext === 'vtt') text = cues.map(cue => cue.text).join('\n')
  if (!text) throw Error('没有找到可导入的文字，请检查文案内容。')
  return {text, cues}
}
