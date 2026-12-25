import { fetchPageWithIcon } from '../../../core/linkIcon.ts'
import { publicFetch } from '../../../core/publicFetch.ts'

/**
 * Link previews for Cue on the web: POST `{ url }` to /functions/v1/preview with the person's
 * own Supabase access token. A browser can't read another site's page, so this reads it as the
 * Mac and iPhone do for themselves, and answers with a `LinkPage`: its title, where it's
 * from, its icon and the words it's found by.
 *
 * Only for people signed in, whose notes (links included) are on this server already.
 * Links are neither stored nor logged here. See docs/SYNC.md.
 */

/** Where this function reaches sign-in (inside Supabase's network locally). */
const API = Deno.env.get('SUPABASE_URL')!
const KEY = JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '{}').default ?? Deno.env.get('SUPABASE_ANON_KEY')!

const MAX_URL = 2048
/** Together inside the 20 s the app waits (`REQUEST_TIMEOUT` in `core/sync/supabase.ts`), a second try at the page included. */
const TIMEOUTS = { page: 6000, icon: 3000 }

// A token is what lets someone in, never the page asking, so any origin may ask.
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type, x-retry-count, traceparent, tracestate, baggage',
  'access-control-max-age': '86400'
}

const read = publicFetch(fetch, async (host) => {
  const found = await Promise.allSettled([Deno.resolveDns(host, 'A'), Deno.resolveDns(host, 'AAAA')])
  return found.flatMap((answer) => (answer.status === 'fulfilled' ? answer.value : []))
})

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { ...CORS, allow: 'POST, OPTIONS' } })

  const token = /^Bearer (.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
  if (!token) return json({ error: 'invalid_token' }, 401)

  const { url } = ((await request.json().catch(() => null)) ?? {}) as { url?: unknown }
  if (typeof url !== 'string' || url.length > MAX_URL || !/^https?:\/\//i.test(url)) return json({ error: '`url` must be a web address.' }, 400)

  // Nothing here reads the database, which is what checks the token for the other functions.
  // So have it checked first: otherwise anyone could send this off to fetch pages.
  try {
    const user = await fetch(`${API}/auth/v1/user`, { headers: { apikey: KEY, authorization: `Bearer ${token}` } })
    await user.body?.cancel()
    if (!user.ok) return user.status < 500 ? json({ error: 'invalid_token' }, 401) : json({ error: 'Couldn’t check the token.' }, 503)
  } catch {
    return json({ error: 'Couldn’t check the token.' }, 503)
  }

  try {
    return json(await fetchPageWithIcon(url, read, TIMEOUTS))
  } catch {
    return json({ error: 'Couldn’t read that page.' }, 422)
  }
})

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } })
}
