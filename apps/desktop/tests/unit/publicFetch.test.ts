import { describe, expect, it, vi } from 'vitest'
import { fetchPageWithIcon } from '@shared/linkIcon'
import { isPublicAddress, publicFetch } from '@shared/publicFetch'

const NAMES: Record<string, string[]> = {
  'example.com': ['93.184.215.14', '2606:2800:21f:cb07:6820:80da:af6b:8b2c'],
  'inside.example.com': ['10.0.0.5'],
  'both.example.com': ['93.184.215.14', '127.0.0.1']
}
const resolve = async (host: string): Promise<string[]> => NAMES[host] ?? []

/** `publicFetch` over a few made-up answers, and every address it really went to. */
function web(answers: Record<string, () => Response>) {
  const visited: string[] = []
  const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
    expect(init.redirect).toBe('manual')
    visited.push(url)
    return answers[url]?.() ?? new Response('<title>A page</title>', { headers: { 'content-type': 'text/html' } })
  })
  return { visited, read: publicFetch(fetchImpl, resolve) }
}

const to = (location: string) => () => new Response(null, { status: 302, headers: { location } })

describe('reading pages for other people', () => {
  it('knows which addresses are on the open internet', () => {
    for (const ip of ['93.184.215.14', '172.32.0.1', '100.128.0.1', '2606:4700::1111', '2001:4860:4860::8888']) expect(isPublicAddress(ip), ip).toBe(true)
    for (const ip of ['0.0.0.0', '10.1.2.3', '127.0.0.1', '100.64.0.1', '169.254.169.254', '172.16.0.1', '192.168.1.1', '198.18.0.1', '224.0.0.1', '255.255.255.255'])
      expect(isPublicAddress(ip), ip).toBe(false)
    for (const ip of ['::', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::a00:1', 'fc00::1', 'fd12::1', 'fe80::1', 'ff02::1', '2001::1', '2001:db8::1', '2002:a00:1::'])
      expect(isPublicAddress(ip), ip).toBe(false)
    for (const ip of ['', 'example.com', '1.2.3', '1.2.3.999']) expect(isPublicAddress(ip), ip).toBe(false)
  })

  it('refuses anything but a public website, before asking for it', async () => {
    const { read, visited } = web({})
    for (const url of [
      'http://127.0.0.1/',
      'http://2130706433/',
      'http://0x7f.1/',
      'http://[::1]/',
      'http://[::ffff:169.254.169.254]/',
      'https://inside.example.com/',
      'https://both.example.com/',
      'https://nowhere.example.com/',
      'https://example.com:8443/',
      'https://me:secret@example.com/',
      'file:///etc/passwd'
    ]) {
      await expect(fetchPageWithIcon(url, read), url).rejects.toThrow('Not a public address')
    }
    expect(visited).toEqual([])
  })

  it('follows redirects, checking each', async () => {
    const { read, visited } = web({
      'https://example.com/old': to('/new'),
      'https://example.com/trap': to('http://169.254.169.254/latest/meta-data'),
      'https://example.com/loop': to('/loop')
    })
    const { preview } = await fetchPageWithIcon('https://example.com/old', read)
    expect(preview.title).toBe('A page')
    expect(visited.slice(0, 2)).toEqual(['https://example.com/old', 'https://example.com/new'])
    await expect(fetchPageWithIcon('https://example.com/trap', read)).rejects.toThrow('Not a public address')
    await expect(fetchPageWithIcon('https://example.com/loop', read)).rejects.toThrow('Too many redirects')
    expect(visited).not.toContain('http://169.254.169.254/latest/meta-data')
  })

  it('leaves out an icon that isn’t somewhere public', async () => {
    const { read, visited } = web({
      'https://example.com/': () => new Response('<title>Hello there</title><link rel="icon" href="http://10.0.0.1/icon.png">', { headers: { 'content-type': 'text/html' } })
    })
    const { preview } = await fetchPageWithIcon('https://example.com/', read)
    expect(preview).toMatchObject({ title: 'Hello there', icon: null })
    expect(visited).toEqual(['https://example.com/'])
  })

  it('stops reading a page that doesn’t end', async () => {
    let sent = 0
    const { read } = web({
      'https://example.com/': () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              controller.enqueue(new TextEncoder().encode(sent ? 'x'.repeat(100_000) : '<title>Endless page</title>'))
              sent += 100_000
            }
          }),
          { headers: { 'content-type': 'text/html' } }
        )
    })
    const { preview } = await fetchPageWithIcon('https://example.com/', read)
    expect(preview.title).toBe('Endless page')
    expect(sent).toBeLessThan(2_500_000)
  })
})
