import type { IconFetch } from './linkIcon'

/**
 * `fetch` for a server that reads pages for other people (`supabase/functions/preview`): it
 * only goes to public websites, never to an address inside the network it runs in, and
 * reads only so much of an answer. Every redirect is checked like the first address.
 *
 * The name is looked up here and again by `fetch`, so a name that changes its answer in
 * between could still get through. What limits that is the caller: it returns a page's
 * title and a little of its text, never the answer itself.
 */

const MAX_REDIRECTS = 8
const MAX_BYTES = 2_000_000

/** The addresses a name has (A and AAAA). Empty, or a rejection, when it has none. */
export type Resolve = (host: string) => Promise<string[]>

type Fetch = (url: string, init: RequestInit) => Promise<Response>

export function publicFetch(fetchImpl: Fetch, resolve: Resolve): IconFetch {
  return async (address, init) => {
    let url = address
    for (let hops = 0; hops <= MAX_REDIRECTS; hops++) {
      await checkPublic(url, resolve)
      const res = await fetchImpl(url, { ...init, redirect: 'manual' })
      const location = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
      if (!location) {
        const body = res.body && limited(res.body)
        return { ok: res.ok, url, headers: res.headers, body, text: () => new Response(body).text() }
      }
      void res.body?.cancel().catch(() => {})
      url = new URL(location, url).href
    }
    throw new Error('Too many redirects')
  }
}

async function checkPublic(address: string, resolve: Resolve): Promise<void> {
  const url = new URL(address)
  // Only websites, where websites are: no other ports, and nobody's password.
  if (!/^https?:$/.test(url.protocol) || url.port || url.username || url.password) throw new Error('Not a public address')
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const isAddress = host.includes(':') || /^[\d.]+$/.test(host)
  const addresses = isAddress ? [host] : await resolve(host)
  if (!addresses.length || !addresses.every(isPublicAddress)) throw new Error('Not a public address')
}

/** Whether an IP address, as `URL` or DNS writes it, is on the open internet. */
export function isPublicAddress(address: string): boolean {
  if (address.includes(':')) {
    const [first, second] = address.split(':').map((group) => parseInt(group || '0', 16))
    // Global addresses are 2000::/3. Of those, not Teredo or 6to4, which lead to an IPv4
    // address, and not the ones for documentation.
    return first >= 0x2000 && first <= 0x3fff && first !== 0x2002 && !(first === 0x2001 && (second < 0x200 || second === 0xdb8))
  }
  const parts = address.split('.').map(Number)
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false
  const [a, b, c] = parts
  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
  )
}

/** The first `MAX_BYTES` of a body, which then ends: a page's header and first paragraphs are near its start. */
function limited(body: ReadableStream<Uint8Array<ArrayBuffer>>): ReadableStream<Uint8Array<ArrayBuffer>> {
  const reader = body.getReader()
  let left = MAX_BYTES
  return new ReadableStream({
    async pull(controller) {
      const { done, value } = await reader.read()
      if (done) return controller.close()
      controller.enqueue(value.subarray(0, left))
      left -= value.byteLength
      if (left > 0) return
      controller.close()
      void reader.cancel().catch(() => {})
    },
    cancel: (reason) => reader.cancel(reason)
  })
}
