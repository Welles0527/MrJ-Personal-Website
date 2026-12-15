// MagicJ authenticates this server-to-server request. The browser never needs a cloud credential.
export async function send(message) {
  const endpoint = 'https://www.magicj.cn/officialwebsite/api/opc'
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify(message)
    })
    if (!response.ok) throw new Error()
    const result = await response.json()
    if (typeof result?.ok !== 'boolean') throw new Error()
    return result
  } catch {
    throw new Error('未收到俱乐部云服务的有效响应。如已提交，请先刷新查看结果。')
  }
}
