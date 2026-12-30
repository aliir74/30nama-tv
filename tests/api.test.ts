import { describe, expect, it, vi } from 'vitest'
import { call, result, session } from '../src/api/client'
import { api } from '../src/api/endpoints'
import { coverOf, hms, isLatin, nameOf, posterOf } from '../src/api/types'
import { envelope, refused, serve, title } from './support'

describe('client', () => {
  it('sends the form and the session token, leaving out empty fields', async () => {
    const server = serve({ search: 'ok' })
    await call('search')
    expect(server.calls[0]?.headers.has('c-token')).toBe(false)
    session.set('secret')
    await expect(call('search', { a: 1, b: false, c: null, d: undefined })).resolves.toEqual(envelope('ok'))
    expect(server.calls[1]?.form).toEqual({ a: '1', b: 'false' })
    expect(server.calls[1]?.headers.get('c-token')).toBe('secret')
    session.clear()
    expect(session.get()).toBeNull()
  })

  it.each([
    ['204', () => new Response(null, { status: 204 }), 204],
    ['a blank 200', () => new Response(' \n'), 200],
  ])('treats %s as success without a result', async (_name, answer, status) => {
    serve({ observer: answer })
    await expect(call('observer')).resolves.toEqual({ status, success: true, error: false, msg: null, result: null })
  })

  it('reports a Cloudflare page as a challenge without retrying', async () => {
    const server = serve({ user: () => new Response(' <html>', { status: 503 }) })
    await expect(call('user')).rejects.toMatchObject({ kind: 'challenge', status: 503 })
    expect(server.calls).toHaveLength(1)
  })

  it.each([
    [401, 'Access Denied', 'Access Denied'],
    [403, null, 'دسترسی ندارید'],
  ])('reports status %i as unauthorized', async (status, msg, message) => {
    serve({ user: refused(msg, status) })
    await expect(call('user')).rejects.toMatchObject({ kind: 'unauthorized', status, message })
  })

  it('retries network failures with growing pauses, then gives up', async () => {
    vi.useFakeTimers()
    const answers: unknown[] = [new Error('offline'), new Error('offline'), 'back']
    const server = serve({ user: () => answers.shift() })
    const recovered = call('user')
    await vi.advanceTimersByTimeAsync(1499)
    expect(server.calls).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(server.calls).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(3000)
    await expect(recovered).resolves.toMatchObject({ result: 'back' })
    await expect(call('gone', {}, { retries: 0 })).rejects.toMatchObject({ kind: 'network', message: expect.stringContaining('unexpected request') as unknown })
    vi.stubGlobal('fetch', () => Promise.reject('not an Error'))
    await expect(call('user', {}, { retries: 0 })).rejects.toMatchObject({ kind: 'network', message: 'اتصال برقرار نشد' })
  })

  it('turns success:false into an error with the server message', async () => {
    const server = serve({ search: refused('search cannot be empty') })
    await expect(result('search')).rejects.toMatchObject({ kind: 'rejected', message: 'search cannot be empty' })
    server.set('search', refused(null))
    await expect(result('search')).rejects.toMatchObject({ message: 'خطای ناشناخته' })
  })
})

describe('endpoints', () => {
  it.each<[string, () => Promise<unknown>, string, object]>([
    ['qrCode', () => api.qrCode(), 'qrlogin_code', {}],
    ['logout', () => api.logout(), 'logout', {}],
    ['home', () => api.home(), 'home', {}],
    ['single', () => api.single(5), 'single', { post_id: '5' }],
    ['search', () => api.search('matrix'), 'search', { query: 'matrix', streamonly: 'true', page: '1' }],
    ['archive', () => api.archive('drama'), 'archive', { slugs: 'drama', streamonly: 'true', page: '1', orderby: 'relevant', order: 'desc' }],
    [
      'advancedSearch',
      () => api.advancedSearch({ genre: ['drama'] }),
      'advanced_search',
      { parameters: '{"genre":["drama"]}', orderby: 'relevant', order: 'desc', page: '1' },
    ],
    ['notifications', () => api.notifications(), 'notification', { page: '1' }],
    ['stream', () => api.stream(7), 'stream', { post_id: '7' }],
    ['free stream', () => api.stream(7, true), 'stream', { post_id: '7', free_stream: '1' }],
    ['list', () => api.list('favorite'), 'user_list', { action: 'list', group: 'favorite', page: '1', orderby: 'add_list', order: 'DESC' }],
    ['observer', () => api.observer(1, 2, 3, 4, 5, 't'), 'observer', { post_id: '1', file_id: '2', user_id: '3', time: '4', duration: '5', token: 't' }],
  ])('%s asks the right action', async (_name, run, action, form) => {
    const server = serve({ [action]: {} })
    await run()
    expect(server.calls.map((c) => [c.action, c.form])).toEqual([[action, form]])
  })

  it('returns the login token only once the code is approved', async () => {
    const server = serve({ qrlogin_login: refused('CODE_NOT_USED') })
    await expect(api.qrLogin('abc')).resolves.toBeNull()
    server.set('qrlogin_login', { token: 'secret' })
    await expect(api.qrLogin('abc')).resolves.toBe('secret')
    expect(server.of('qrlogin_login')).toEqual([{ auth_code: 'abc' }, { auth_code: 'abc' }])
  })
})

describe('runtime config', () => {
  const load = async (key?: string) => {
    vi.resetModules()
    vi.stubEnv('VITE_API_KEY', key)
    const config = await import('../src/api/config')
    await config.loadRuntimeConfig()
    vi.unstubAllEnvs()
    return config.API_KEY
  }
  const packageFile = (status: number, responseText: string, fails = false) => {
    const open = vi.fn()
    class FakeXhr {
      status = status
      responseText = responseText
      onload?: () => void
      onerror?: () => void
      open = open
      send() {
        if (fails) this.onerror?.()
        else this.onload?.()
      }
    }
    vi.stubGlobal('XMLHttpRequest', FakeXhr)
    return open
  }

  it('uses the key compiled into the build without reading a file', async () => {
    const open = packageFile(200, '{}')
    await expect(load('built-in')).resolves.toBe('built-in')
    expect(open).not.toHaveBeenCalled()
  })

  it.each([
    ['http', 200],
    ['file://, which reports status 0', 0],
  ])('reads config.json over %s', async (_name, status) => {
    const open = packageFile(status, '{"apiKey":" from-file "}')
    await expect(load()).resolves.toBe('from-file')
    expect(open).toHaveBeenCalledWith('GET', './config.json')
  })

  it.each<[string, () => unknown]>([
    ['is missing', () => packageFile(404, '')],
    ['is empty on file://', () => packageFile(0, '')],
    ['cannot be read', () => packageFile(0, '', true)],
    ['has no key', () => packageFile(200, '{}')],
  ])('explains the missing key when config.json %s', async (_name, arrange) => {
    arrange()
    const error = vi.spyOn(console, 'error').mockReturnValue(undefined)
    await expect(load()).resolves.toBe('')
    expect(error).toHaveBeenCalledWith(expect.stringContaining('No client key'))
  })
})

describe('title helpers', () => {
  it('prefers the local name and the webp images', () => {
    expect(nameOf(title(1, { title: { english: 'Dune', local: ' تل‌ماسه ' } }))).toBe('تل‌ماسه')
    expect(nameOf(title(1, { title: { english: 'Dune', local: ' ' } }))).toBe('Dune')
    expect([isLatin('Dune 2'), isLatin('تل')]).toEqual([true, false])
    const image = { poster: { webp: { large: 'w' }, jpg: { large: 'j', small: 's' } }, cover: { webp: 'cw', jpg: 'cj' } }
    expect([posterOf(title(1, { image })), posterOf(title(1, { image }), 'small'), posterOf(title(1))]).toEqual(['w', 's', undefined])
    expect([coverOf({ image }), coverOf({ image: { cover: { jpg: 'cj' } } }), coverOf({})]).toEqual(['cw', 'cj', undefined])
  })

  it('reads times as seconds', () => {
    expect(['00:01:30', '1:00:00', '45', '', null, 'x:10'].map(hms)).toEqual([90, 3600, 45, null, null, null])
  })
})
