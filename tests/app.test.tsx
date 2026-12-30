import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { session } from '../src/api/client'
import { click, envelope, file, flush, page, press, RED, refused, serve, title } from './support'

const user = { user_id: 1, user_name: 'viewer', user_type: 'golden', user_allowed_to_stream: true, user_expire: { days: 3 } }
const everything = {
  user,
  notification: { notifications: [] },
  home_stream: { hero_header: page(title(1)) },
  continue_watching: page(title(2)),
  menu: { categories: [], genres: [{ id: 1, name: 'Drama', slug: 'drama' }] },
  user_list: page(),
  user_mylist: { watchlist: { post: [] }, favorite: { post: [] } },
  advanced_search_parameters: { type: [], genre: [], imdb_rate: [], country: [], language: [], min_year: 0, max_year: 1 },
  archive: page(title(3)),
  single: title(1),
  stream: { info: { title: { english: 'Playing', local: null } }, hls: [file(1)] },
  logout: true,
  qrlogin_code: { code: 'abc', url: 'https://auth.test/abc' },
  qrlogin_login: refused('CODE_NOT_USED'),
}

// The app builds its query cache when the module loads, so each test loads a fresh copy.
async function start(actions: Record<string, unknown>) {
  vi.useFakeTimers()
  const server = serve(actions)
  vi.resetModules()
  const { default: App } = await import('../src/App')
  const { log } = await import('../src/lib/log')
  const view = render(<App />)
  await flush(10)
  return { server, log, ...view }
}

beforeEach(() => session.set('secret'))
const heading = () => [...document.querySelectorAll('.screen:not([hidden]) h1')].map((h) => h.textContent)
const section = async (label: string) => {
  const item = [...document.querySelectorAll('.screen:not([hidden]) .rail-label')].find((el) => el.textContent === label)
  act(() => item?.closest<HTMLElement>('.rail-item')?.click())
  await flush(10)
}

describe('App', () => {
  it('opens every screen from the remote', async () => {
    await start(everything)
    expect(heading()).toEqual(['Title 1'])
    for (const [label, title] of [
      ['دسته‌بندی‌ها', 'دسته‌بندی‌ها'],
      ['لیست من', 'لیست من'],
      ['اعلان‌ها', 'اعلان‌ها'],
      ['حساب و تنظیمات', 'حساب و تنظیمات'],
    ] as const) {
      await section(label)
      expect(heading()).toEqual([title])
    }
    await section('جستجو')
    expect(document.querySelector('.keyboard')).toBeTruthy()
    await section('دسته‌بندی‌ها')
    await click('Drama')
    await flush(10)
    expect(heading()).toEqual(['Drama'])
    await press(27)
    await click('جستجوی پیشرفته')
    expect(heading()).toEqual(['جستجوی پیشرفته'])
    await press(27)
    await press(27)
    await click('جزئیات')
    await flush(10)
    expect(document.querySelector('.title-page')).toBeTruthy()
    await press(27)
    await click('▶ پخش')
    await flush(10)
    expect(document.querySelector('.player')).toBeTruthy()
  })

  it('returns an expired session to the QR screen, and signs in again', async () => {
    const { server } = await start({ ...everything, user: refused('Access Denied', 401) })
    expect(session.get()).toBeNull()
    await vi.waitFor(() => expect(screen.getByText('https://auth.test/abc')).toBeTruthy())
    expect(server.of('user')).toHaveLength(1)
    server.set('user', user)
    server.set('qrlogin_login', { token: 'renewed' })
    await flush(5000)
    await flush(10)
    expect(session.get()).toBe('renewed')
    expect(heading()).toEqual(['Title 1'])
  })

  it('starts at the QR screen without a session', async () => {
    session.clear()
    const { server } = await start(everything)
    expect(document.querySelector('.login')).toBeTruthy()
    expect(server.of('user')).toEqual([])
  })

  it('keeps the session when the server is only unreachable', async () => {
    await start({ ...everything, user: new Error('offline') })
    expect(document.querySelector('.spinner')).toBeTruthy()
    await flush(5000)
    expect(screen.getByText('offline')).toBeTruthy()
    expect(session.get()).toBe('secret')
  })

  it('retries a network failure once, but not a refusal', async () => {
    const { server, log } = await start({ ...everything, continue_watching: refused('maintenance'), menu: new Error('offline') })
    await section('دسته‌بندی‌ها')
    await flush(60_000)
    expect(screen.getByText('offline')).toBeTruthy()
    act(() => log('playback', false, 'decode'))
    await press(RED)
    expect(document.querySelector('.debug .fail')?.textContent).toContain('✗ playback decode')
    // The client itself tries three times per query attempt.
    expect(server.of('menu')).toHaveLength(6)
    expect(server.of('continue_watching')).toHaveLength(1)
  })

  it('shows the diagnostic log on the red key, except while typing', async () => {
    await start({ ...everything, user: { ...user, user_expire: undefined }, qrlogin_login: envelope(null) })
    const input = document.body.appendChild(document.createElement('input'))
    await press(82, input)
    expect(document.querySelector('.debug')).toBeNull()
    await press(RED)
    expect(document.querySelector('.debug .ok')?.textContent).toContain('user viewer · golden · ?d')
    await press(RED)
    expect(document.querySelector('.debug')).toBeNull()
    input.remove()
  })
})

describe('entry point', () => {
  it('renders the app into the page once the client key is ready', async () => {
    vi.stubEnv('VITE_API_KEY', 'key')
    serve(everything)
    const root = document.body.appendChild(document.createElement('div'))
    root.id = 'root'
    vi.resetModules()
    await act(async () => {
      await import('../src/main')
    })
    await vi.waitFor(() => expect(root.childElementCount).toBeGreaterThan(0))
    root.remove()
    vi.unstubAllEnvs()
  })

  it('fails clearly without its root element', async () => {
    vi.resetModules()
    await expect(import('../src/main')).rejects.toThrow('no #root')
  })
})
