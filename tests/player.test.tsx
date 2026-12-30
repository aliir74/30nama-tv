import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { StreamItem } from '../src/api/types'
import { logStore } from '../src/lib/log'
import { settings } from '../src/lib/settings'
import { StackProvider } from '../src/nav/stack'
import { useStack } from '../src/nav/useStack'
import { attach } from '../src/player/engine'
import { Player } from '../src/player/Player'
import { at, BACK, choose, click, DOWN, ENTER, file, flush, LEFT, mount, opened, press, refused, RIGHT, serve } from './support'

vi.mock('../src/player/engine', () => ({ attach: vi.fn() }))
const [PLAY_PAUSE, STOP, FORWARD, REWIND, NEXT, PREVIOUS] = [10252, 413, 417, 412, 10233, 10232]

const engine = {
  levels: vi.fn(() => [
    { index: 0, height: 480 },
    { index: 1, height: 720 },
  ]),
  setLevel: vi.fn(),
  currentLevel: vi.fn(() => -1),
  destroy: vi.fn(),
}
beforeEach(() => {
  vi.mocked(attach).mockReset().mockReturnValue(engine)
  engine.setLevel.mockClear()
  engine.destroy.mockClear()
  settings.set({ subLang: 'fa', subSize: 'm', audio: '2', quality: 0 })
})

type Stream = { hls: StreamItem[]; continue_watching?: object | null; info?: object }
const info = { post_id: 1, title: { english: 'Dune', local: null } }

// jsdom's <video> has no engine, so this one keeps the clock and fires the events a browser would.
function fakeVideo() {
  const el = document.querySelector('video')
  if (!el) throw new Error('no video')
  const state = { currentTime: 0, duration: 1000, paused: true }
  Object.defineProperties(el, {
    currentTime: {
      configurable: true,
      get: () => state.currentTime,
      set: (v: number) => {
        state.currentTime = v
      },
    },
    duration: { configurable: true, get: () => state.duration },
    paused: { configurable: true, get: () => state.paused },
  })
  const play = vi.spyOn(el, 'play').mockImplementation(async () => {
    state.paused = false
    fireEvent.play(el)
    fireEvent.playing(el)
  })
  vi.spyOn(el, 'pause').mockImplementation(() => {
    state.paused = true
    fireEvent.pause(el)
  })
  const to = async (t: number) => {
    state.currentTime = t
    fireEvent.timeUpdate(el)
    await flush()
  }
  return { el, state, play, to }
}

type Options = { fileId?: number; user?: unknown; start?: boolean; observer?: unknown }
async function open(stream: Stream, { fileId, user = { user_id: 77 }, start = true, observer = true }: Options = {}) {
  const server = serve({ stream: { info, ...stream }, user, observer })
  const view = await mount((active) => <Player id={1} fileId={fileId} active={active} />)
  const video = fakeVideo()
  if (start) {
    await act(async () => {
      fireEvent.loadedMetadata(video.el)
    })
    await flush(1)
  }
  return { ...view, server, ...video }
}
const hideControls = async () => {
  await flush(5000)
  expect(document.querySelector('.osd')).toBeNull()
}
const osd = () => !!document.querySelector('.osd')
const clocks = () => [...document.querySelectorAll('.timeline span')].map((s) => s.textContent)
const lastLog = () => logStore.snapshot().at(-1)

describe('starting playback', () => {
  it('starts the saved episode where the viewer stopped, with the saved preferences', async () => {
    settings.set({ audio: '6', quality: 720 })
    const { state, play } = await open({ hls: [file(1), file(2)], continue_watching: { post_id: 1, file_id: 2, time: 125 } })
    expect(attach).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'https://media.test/2.m3u8', { channels: '6', maxHeight: 720 }, expect.any(Function))
    expect(state.currentTime).toBe(125)
    expect(play).toHaveBeenCalledOnce()
    expect(document.querySelector('.spinner')).toBeNull()
    expect(screen.getByText('Dune')).toBeTruthy()
  })

  it.each([
    [2, { post_id: 1, file_id: 1, time: 50 }, 2],
    [undefined, { post_id: 1, file_id: 1, time: 0 }, 1],
    [undefined, null, 1],
    [99, null, 1],
  ])('starts file %s with resume point %o from the beginning', async (fileId, continue_watching, expected) => {
    const { state } = await open({ hls: [file(1), file(2)], continue_watching }, { fileId })
    expect(vi.mocked(attach).mock.lastCall?.[1]).toBe(`https://media.test/${expected}.m3u8`)
    expect(state.currentTime).toBe(0)
  })

  it('reports a stream that cannot load, and its remote keys stay harmless', async () => {
    serve({ stream: refused('expired'), user: { user_id: 1 } })
    await mount((active) => <Player id={1} active={active} />)
    expect(screen.getByText('expired')).toBeTruthy()
    for (const key of [PLAY_PAUSE, FORWARD, NEXT, PREVIOUS]) await press(key)
    await flush(6000)
    expect(opened()).toBeNull()
    expect(attach).not.toHaveBeenCalled()
  })

  it('waits when a file has no playlist', async () => {
    await open({ hls: [file(1, { file: { m3u8: [] } })] }, { start: false })
    expect(attach).not.toHaveBeenCalled()
    expect(document.querySelector('.spinner')).toBeTruthy()
    expect(clocks()).toEqual(['00:00', '---:--'])
  })

  it('shows a fatal playback error, and clears it when the stream is renewed', async () => {
    const { client, server } = await open({ hls: [file(1)] }, { start: false })
    act(() => vi.mocked(attach).mock.lastCall?.[3]('decode'))
    expect(screen.getByText('خطای پخش: decode')).toBeTruthy()
    server.set('stream', { info, hls: [file(1, { options: { token: 'new' } })] })
    await act(() => client.invalidateQueries({ queryKey: ['stream'] }))
    await flush(1)
    expect(screen.queryByText('خطای پخش: decode')).toBeNull()
    expect(document.querySelector('.spinner')).toBeTruthy()
    expect(engine.destroy).toHaveBeenCalledOnce()
    expect(attach).toHaveBeenCalledTimes(2)
  })

  it('logs refused autoplay and play', async () => {
    const { el, play } = await open({ hls: [file(1)] }, { start: false })
    play.mockRejectedValue(new Error('NotAllowed'))
    fireEvent.loadedMetadata(el)
    await flush()
    expect(lastLog()).toMatchObject({ step: 'autoplay', ok: false, detail: 'NotAllowed' })
    await press(PLAY_PAUSE)
    expect(lastLog()).toMatchObject({ step: 'play', ok: false })
  })
})

describe('progress', () => {
  it('reports every 30 seconds, on pause and when the app is hidden', async () => {
    const setScreenSaver = vi.fn()
    vi.stubGlobal('webapis', { appcommon: { setScreenSaver, AppCommonScreenSaverState: { SCREEN_SAVER_OFF: 0, SCREEN_SAVER_ON: 1 } } })
    const { server, to, state, unmount } = await open({ hls: [file(1)] })
    expect(setScreenSaver).toHaveBeenLastCalledWith(0)
    await to(29)
    expect(server.of('observer')).toEqual([])
    await to(30.7)
    expect(server.of('observer')).toEqual([{ post_id: '1', file_id: '1', user_id: '77', time: '30', duration: '1000', token: 'token-1' }])
    await to(40)
    state.duration = NaN
    await press(PLAY_PAUSE)
    expect(server.of('observer').at(-1)).toMatchObject({ time: '40', duration: '0' })
    expect(setScreenSaver).toHaveBeenLastCalledWith(1)
    await press(PLAY_PAUSE)
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    fireEvent(document, new Event('visibilitychange'))
    expect(state.paused).toBe(false)
    hidden.mockReturnValue(true)
    fireEvent(document, new Event('visibilitychange'))
    expect(state.paused).toBe(true)
    unmount()
    expect(setScreenSaver).toHaveBeenLastCalledWith(1)
  })

  it('keeps playing when reports fail or the viewer is unknown', async () => {
    const first = await open({ hls: [file(1)] }, { observer: new Error('offline') })
    await first.to(31)
    await flush()
    expect(lastLog()).toMatchObject({ step: 'observer', ok: false, detail: 'offline' })
    first.unmount()
    const { to, server } = await open({ hls: [file(1)] }, { user: refused('no user') })
    await to(31)
    expect(server.of('observer')).toEqual([])
  })
})

describe('subtitles', () => {
  const text = '1\n00:00:01 --> 00:00:03\nHello\nthere'
  const withSubtitles = [file(1, { file: { subtitle: { fa: 'https://media.test/fa', en: 'https://media.test/en' } } })]

  it('keeps the current subtitles when the previous download finishes last', async () => {
    settings.set({ subLang: 'off' })
    const { to } = await open({ hls: withSubtitles })
    let finish!: (response: Response) => void
    const delayed = new Promise<Response>((resolve) => {
      finish = resolve
    })
    const fetchSub = vi.fn((url: string) => (url.endsWith('/fa') ? delayed : Promise.resolve(new Response(text))))
    vi.stubGlobal('fetch', fetchSub)
    settings.set({ subLang: 'fa' })
    await flush(1)
    expect(fetchSub).toHaveBeenCalledWith('https://media.test/fa')
    settings.set({ subLang: 'en' })
    await flush(5)
    await to(2)
    expect(document.querySelector('.subtitle')?.textContent).toBe('Hellothere')
    finish(new Response(text.replace('Hello', 'Late')))
    await flush(5)
    expect(document.querySelector('.subtitle')?.textContent).toBe('Hellothere')
  })

  it('shows the cue at the right time and drops it when the language changes', async () => {
    const { to } = await open({ hls: withSubtitles })
    expect(lastLog()).toMatchObject({ step: 'subtitle fa', ok: false })
    serveSubtitles({ fa: text, en: '<html>' })
    settings.set({ subLang: 'off' })
    await flush(1)
    settings.set({ subLang: 'fa' })
    await flush(5)
    await to(2)
    expect(document.querySelector('.subtitle')?.textContent).toBe('Hellothere')
    expect(document.querySelector('.subtitle')?.className).toContain('size-m raised')
    await hideControls()
    expect(document.querySelector('.subtitle')?.className).not.toContain('raised')
    await to(4)
    expect(document.querySelector('.subtitle')).toBeNull()
    await to(2)
    await press(DOWN)
    await choose('زیرنویس: فارسی')
    await choose('انگلیسی')
    await flush(5)
    expect(document.querySelector('.subtitle')).toBeNull()
    expect(settings.get().subLang).toBe('en')
    expect(lastLog()).toMatchObject({ step: 'subtitle en', ok: false })
    await choose('زیرنویس: انگلیسی')
    await click('خاموش')
    expect(at('زیرنویس: خاموش')).toBeTruthy()
  })

  function serveSubtitles(files: Record<string, string>) {
    vi.stubGlobal('fetch', async (url: string) => new Response(files[url.slice(url.lastIndexOf('/') + 1)]))
  }
})

describe('remote control', () => {
  it('hides the controls while playing, and any key brings them back', async () => {
    const { state } = await open({ hls: [file(1)] })
    expect(document.querySelector('[data-focus-key="pl-seek"] .timeline')?.className).toContain('focused')
    await hideControls()
    await press(DOWN)
    expect(osd()).toBe(true)
    await press(BACK)
    expect(osd()).toBe(false)
    await press(ENTER)
    expect([state.paused, osd()]).toEqual([true, true])
    await flush(10_000)
    expect(osd()).toBe(true)
    await press(ENTER)
    expect(state.paused).toBe(false)
    await press(PLAY_PAUSE)
    await press(BACK)
    expect(opened()).toBeNull()
  })

  it('adds up quick seeks, speeds up while held and lands after a pause', async () => {
    const { state } = await open({ hls: [file(1)] })
    state.currentTime = 100
    await hideControls()
    await press(RIGHT)
    expect(document.querySelector('.peek')).toBeTruthy()
    for (let i = 0; i < 4; i++) await press(RIGHT)
    expect(clocks()[0]).toBe('02:50')
    expect(state.currentTime).toBe(100)
    for (let i = 0; i < 6; i++) await press(RIGHT)
    expect(clocks()[0]).toBe('06:20')
    await flush(700)
    expect(state.currentTime).toBe(380)
    await flush(2000)
    expect(document.querySelector('.peek')).toBeNull()
    await press(LEFT)
    await press(ENTER)
    expect(state.currentTime).toBe(370)
    await press(RIGHT)
    await press(BACK)
    await flush(1000)
    expect(state.currentTime).toBe(370)
  })

  it('scrubs from the focused seek bar and stays inside the video', async () => {
    const { state, el } = await open({ hls: [file(1)] })
    state.duration = 4000
    fireEvent.durationChange(el)
    await press(RIGHT)
    await press(ENTER)
    expect(state.currentTime).toBe(10)
    await press(REWIND)
    await flush(700)
    expect(state.currentTime).toBe(0)
    state.currentTime = 3995
    await press(LEFT)
    await press(FORWARD)
    await flush(700)
    expect(state.currentTime).toBe(3999)
    expect(clocks()).toEqual(['1:06:39', '-00:01'])
    state.duration = NaN
    await press(FORWARD)
    await flush(700)
    expect(state.currentTime).toBe(3999)
  })

  it.each([
    ['Stop', STOP],
    ['Back once paused', BACK],
  ])('leaves with %s', async (_name, key) => {
    vi.useFakeTimers()
    serve({ stream: { info, hls: [file(1)] }, user: { user_id: 1 } })
    function Home() {
      const { push } = useStack()
      return <button onClick={() => push({ name: 'player', id: 1 })}>home</button>
    }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <StackProvider root={{ name: 'home' }} render={(r, active) => (r.name === 'player' ? <Player id={r.id} active={active} /> : <Home />)} />
      </QueryClientProvider>,
    )
    fireEvent.click(screen.getByText('home'))
    await flush(10)
    expect(document.querySelector('.player')).toBeTruthy()
    await press(key)
    expect(document.querySelector('.player')).toBeNull()
    expect(engine.destroy).toHaveBeenCalledOnce()
  })
})

describe('a player without its video', () => {
  it('ignores a seek that lands after leaving', async () => {
    const { state, unmount } = await open({ hls: [file(1)] })
    await press(RIGHT)
    unmount()
    await flush(1000)
    expect(state.currentTime).toBe(0)
  })

  it('ignores OK during the intro once renewing the stream fails', async () => {
    const { client, server, state } = await open({ hls: [file(1, { options: { intro_end: '00:01:00' } })] })
    await hideControls()
    server.set('stream', refused('expired'))
    await act(() => client.invalidateQueries({ queryKey: ['stream'] }))
    await flush(1)
    expect(screen.getByText('expired')).toBeTruthy()
    await press(ENTER)
    expect(state.currentTime).toBe(0)
  })

  it('leaves the remote alone while another screen is on top', async () => {
    serve({ stream: { info, hls: [file(1)] }, user: { user_id: 1 } })
    await mount(() => <Player id={1} active={false} />)
    await expect(press(FORWARD)).resolves.toBe(false)
  })
})

describe('intro, episodes and quality', () => {
  const intro = { intro_start: '00:00:10', intro_end: '00:01:00' }

  it('skips the intro with OK or from the controls', async () => {
    const { state, to } = await open({ hls: [file(1, { options: intro })] })
    await to(5)
    expect(screen.queryByText('رد کردن تیتراژ')).toBeNull()
    await to(12)
    await hideControls()
    expect(screen.getByText('OK: رد کردن تیتراژ')).toBeTruthy()
    await press(ENTER)
    expect(state.currentTime).toBe(60)
    await to(20)
    await press(DOWN)
    await choose('رد کردن تیتراژ')
    expect(state.currentTime).toBe(60)
    await to(60)
    expect(screen.queryByText('رد کردن تیتراژ')).toBeNull()
  })

  it('treats an intro without a start as starting at zero', async () => {
    await open({ hls: [file(1, { options: { intro_end: '00:01:00' } })] })
    expect(screen.getByText('رد کردن تیتراژ')).toBeTruthy()
  })

  it('switches quality, and Back closes a panel first', async () => {
    await open({ hls: [file(1)] })
    await choose('کیفیت: خودکار')
    expect([...document.querySelectorAll('.osd-actions .btn')].map((b) => b.textContent)).toEqual(['خودکار', '720p', '480p'])
    await press(BACK)
    expect(screen.queryByText('720p')).toBeNull()
    await choose('کیفیت: خودکار')
    await choose('720p')
    expect(engine.setLevel).toHaveBeenCalledWith(1)
    expect(at('کیفیت: 720p')).toBeTruthy()
  })

  const episodes = [
    file(1, { info: { episode_number: 1, episode_name: 'Pilot' } }),
    file(2, { info: { episode: 'two' } }),
    file(3, { info: { season: 2, episode_number: 1 } }),
  ]

  it('changes episode within the season', async () => {
    const { to, server } = await open({ hls: episodes })
    expect(screen.getByText('Pilot')).toBeTruthy()
    await to(20)
    await choose('قسمت‌ها')
    expect(screen.queryByText('قسمت 3')).toBeNull()
    await choose('قسمت 1')
    expect(opened()).toBeNull()
    await choose('قسمت‌ها')
    await choose('قسمت two')
    expect(opened()).toEqual({ name: 'player', id: 1, fileId: 2 })
    expect(server.of('observer')[0]).toMatchObject({ file_id: '1', time: '20' })
  })

  it('restarts the episode before going to the previous one', async () => {
    const { state } = await open({ hls: episodes }, { fileId: 2 })
    state.currentTime = 40
    await press(PREVIOUS)
    expect([state.currentTime, opened()]).toEqual([0, null])
    await press(PREVIOUS)
    expect(opened()).toEqual({ name: 'player', id: 1, fileId: 1 })
  })

  it('only restarts when there is no previous episode', async () => {
    const { state } = await open({ hls: episodes })
    state.currentTime = 5
    await press(PREVIOUS)
    expect([state.currentTime, opened()]).toEqual([0, null])
    await click('قسمت بعد')
    expect(opened()).toEqual({ name: 'player', id: 1, fileId: 2 })
  })
})

describe('next episode countdown', () => {
  const pair = [file(1, { options: { end: '00:10:00' } }), file(2)]
  const count = () => document.querySelector('.prompt')?.textContent ?? null

  it('counts in playback time from the credits, then plays the next episode', async () => {
    const { to, el, state } = await open({ hls: pair })
    await to(599)
    expect(count()).toBeNull()
    await to(600)
    await to(600)
    await to(604)
    expect(count()).toContain('6 ثانیه')
    state.currentTime = 603
    fireEvent.seeked(el)
    await flush()
    expect(count()).toContain('9 ثانیه')
    await to(500)
    expect(count()).toBeNull()
    fireEvent.seeked(el)
    await to(600)
    await to(600)
    await press(PLAY_PAUSE)
    await to(610)
    expect(opened()).toBeNull()
    await press(PLAY_PAUSE)
    expect(opened()).toEqual({ name: 'player', id: 1, fileId: 2 })
  })

  it('starts 25 seconds before the end without a credits mark, and OK skips the wait', async () => {
    const { to } = await open({ hls: [file(1), file(2)] })
    await to(974)
    await to(975)
    await to(975)
    expect(count()).toContain('10 ثانیه')
    await press(ENTER)
    expect(opened()).toEqual({ name: 'player', id: 1, fileId: 2 })
  })

  it('plays the next episode with OK while the controls are hidden', async () => {
    const { to } = await open({ hls: pair })
    await hideControls()
    await to(600)
    await to(601)
    await press(ENTER)
    expect(opened()).toEqual({ name: 'player', id: 1, fileId: 2 })
  })

  it('Back cancels it, so the end does not start another episode', async () => {
    const { to, el } = await open({ hls: pair })
    await to(600)
    await to(601)
    await press(BACK)
    expect(count()).toBeNull()
    await to(1000)
    fireEvent.ended(el)
    await flush(1)
    expect(opened()).toBeNull()
  })

  it('plays on at the end', async () => {
    const { el } = await open({ hls: pair })
    fireEvent.waiting(el)
    expect(document.querySelector('.spinner')).toBeTruthy()
    fireEvent.ended(el)
    await flush(1)
    expect(opened()).toEqual({ name: 'player', id: 1, fileId: 2 })
  })
})
