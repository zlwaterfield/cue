import { looksValid, SupabaseNotes, Unauthorized } from '../../../core/mcp/notes.ts'
import { BadShare, parseShared, saveShare } from '../../../core/mcp/share.ts'

/**
 * Cue's share sheet on iPhone and iPad: POST `{ date, text, id }` to /functions/v1/share
 * with the person's own Supabase access token, the one the app syncs with. The share is
 * added to that day as the app would add it, and pushed like any device's edit, so it
 * reaches the Mac without Cue on the phone being opened (`core/mcp/share.ts`).
 *
 * Anything other than a 200 leaves the share where the share sheet put it first, in the
 * app's inbox, for the app to add when it next comes to the screen. See docs/SYNC.md.
 */

/** Where this function reaches the database (inside Supabase's network locally). */
const API = Deno.env.get('SUPABASE_URL')!
const KEY = JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '{}').default ?? Deno.env.get('SUPABASE_ANON_KEY')!

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } })

  const token = /^Bearer (.+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
  // Refuse a token that's plainly unusable before doing anything. The signature is checked
  // by the database on every read and write.
  if (!token || !looksValid(token)) return json({ error: 'invalid_token' }, 401)

  let shared
  try {
    shared = parseShared(await request.json())
  } catch (error) {
    return json({ error: error instanceof BadShare ? error.message : 'Send JSON.' }, 400)
  }
  try {
    return json({ added: await saveShare(new SupabaseNotes(API, KEY, token), shared) })
  } catch (error) {
    if (error instanceof Unauthorized) return json({ error: 'invalid_token' }, 401)
    console.error(error)
    return json({ error: 'Cue couldn’t reach your notes.' }, 500)
  }
})

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}
