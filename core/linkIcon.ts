import { fetchPage, type LinkPage } from './links'

/**
 * A link's page with its icon read too, as a data URL: the icon is stored with the preview,
 * so it draws at once, offline too, and Cue's window never loads anything from the web itself.
 */

const PAGE_TIMEOUT = 8000
const ICON_TIMEOUT = 5000
const ICON_MAX_BYTES = 200_000

/** The part of `fetch` this needs. */
export type IconFetch = (
  url: string,
  init: { headers?: Record<string, string>; signal: AbortSignal; redirect: 'follow' }
) => Promise<Pick<Response, 'ok' | 'url' | 'headers' | 'body' | 'text'>>

/** Rejects when the page can't be reached. An icon that can't be is left out. */
export async function fetchPageWithIcon(url: string, fetchImpl: IconFetch, { page = PAGE_TIMEOUT, icon = ICON_TIMEOUT } = {}): Promise<LinkPage> {
  const { preview, search } = await fetchPage(url, fetchImpl, page)
  return { preview: { ...preview, icon: preview.icon ? await iconData(preview.icon, fetchImpl, icon) : null }, search }
}

/** A page's icon as a data URL, or null if it isn't a small image. */
async function iconData(url: string, fetchImpl: IconFetch, timeout: number): Promise<string | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    const res = await fetchImpl(url, { signal: controller.signal, redirect: 'follow' })
    if (!res.ok) return null
    let type = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    // Favicons are often served without an image type.
    if (!type.startsWith('image/') && /\.ico(?:$|\?)/i.test(url)) type = 'image/x-icon'
    if (!type.startsWith('image/') || type.includes('svg')) return null
    if (Number(res.headers.get('content-length') ?? 0) > ICON_MAX_BYTES || !res.body) return null
    // Read up to the limit and no further, whatever the server says the size is.
    let bytes = ''
    const reader = res.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (bytes.length + value.byteLength > ICON_MAX_BYTES) {
        void reader.cancel().catch(() => {})
        return null
      }
      for (const byte of value) bytes += String.fromCharCode(byte)
    }
    return bytes ? `data:${type};base64,${btoa(bytes)}` : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
