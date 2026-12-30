import Hls from 'hls.js'
import { describe, expect, it, vi } from 'vitest'
import { attach } from '../src/player/engine'
import { cueAt, loadCues, parseCues } from '../src/player/subtitles'

function hlsWith(levels: number[]) {
  const handlers = new Map<string, (data: object) => void>()
  vi.spyOn(Hls, 'isSupported').mockReturnValue(true)
  vi.spyOn(Hls.prototype, 'on').mockImplementation(function (this: Hls, name, fn) {
    handlers.set(name, (data) => void Reflect.apply(fn, this, [name, data]))
  })
  vi.spyOn(Hls.prototype, 'loadSource').mockReturnValue(undefined)
  vi.spyOn(Hls.prototype, 'attachMedia').mockReturnValue(undefined)
  Object.defineProperty(Hls.prototype, 'levels', { configurable: true, get: () => levels.map((height) => ({ height })) })
  const startLevel = vi.spyOn(Hls.prototype, 'startLevel', 'set').mockReturnValue(undefined)
  const setLevel = vi.spyOn(Hls.prototype, 'currentLevel', 'set').mockReturnValue(undefined)
  vi.spyOn(Hls.prototype, 'currentLevel', 'get').mockReturnValue(1)
  const auto = vi.spyOn(Hls.prototype, 'autoLevelEnabled', 'get').mockReturnValue(true)
  const setAudio = vi.spyOn(Hls.prototype, 'audioTrack', 'set').mockReturnValue(undefined)
  vi.spyOn(Hls.prototype, 'audioTrack', 'get').mockReturnValue(0)
  return { fire: (name: string, data: object = {}) => handlers.get(name)?.(data), startLevel, setLevel, auto, setAudio }
}

describe('engine with hls.js', () => {
  const video = document.createElement('video')

  it.each([
    ['the best variant within the limit', [240, 1080, 720, 480], 720, 2],
    ['nothing when every variant is higher', [1080, 720], 480, null],
    ['nothing on automatic', [720, 480], 0, null],
  ])('starts at %s', (_name, levels, maxHeight, pick) => {
    const hls = hlsWith(levels)
    attach(video, 'master.m3u8', { channels: '2', maxHeight }, vi.fn())
    hls.fire(Hls.Events.MANIFEST_PARSED)
    expect(hls.startLevel.mock.calls).toEqual(pick === null ? [] : [[pick]])
    expect(hls.setLevel.mock.calls).toEqual(pick === null ? [] : [[pick]])
  })

  it('re-applies the audio choice only when it differs and exists', () => {
    const hls = hlsWith([])
    attach(video, 'master.m3u8', { channels: '6', maxHeight: 0 }, vi.fn())
    hls.fire(Hls.Events.AUDIO_TRACKS_UPDATED, { audioTracks: [{ channels: '2' }] })
    hls.fire(Hls.Events.AUDIO_TRACKS_UPDATED, { audioTracks: [{ channels: '6' }] })
    expect(hls.setAudio).not.toHaveBeenCalled()
    hls.fire(Hls.Events.AUDIO_TRACKS_UPDATED, { audioTracks: [{ channels: '2' }, { channels: '6' }] })
    expect(hls.setAudio).toHaveBeenCalledExactlyOnceWith(1)
  })

  it('recovers from network and media errors and reports only other fatal ones', () => {
    const hls = hlsWith([])
    const startLoad = vi.spyOn(Hls.prototype, 'startLoad').mockReturnValue(undefined)
    const recover = vi.spyOn(Hls.prototype, 'recoverMediaError').mockReturnValue(undefined)
    const onFatal = vi.fn<(message: string) => void>()
    attach(video, 'master.m3u8', { channels: '2', maxHeight: 0 }, onFatal)
    hls.fire(Hls.Events.ERROR, { fatal: false, type: Hls.ErrorTypes.NETWORK_ERROR })
    expect(startLoad).not.toHaveBeenCalled()
    hls.fire(Hls.Events.ERROR, { fatal: true, type: Hls.ErrorTypes.NETWORK_ERROR })
    hls.fire(Hls.Events.ERROR, { fatal: true, type: Hls.ErrorTypes.MEDIA_ERROR })
    expect([startLoad.mock.calls.length, recover.mock.calls.length, onFatal.mock.calls.length]).toEqual([1, 1, 0])
    hls.fire(Hls.Events.ERROR, { fatal: true, type: 'muxError', details: 'remuxAllocError' })
    expect(onFatal).toHaveBeenCalledWith('muxError: remuxAllocError')
  })

  it('lists levels, switches between automatic and manual, and cleans up', () => {
    const hls = hlsWith([480, 720])
    const destroy = vi.spyOn(Hls.prototype, 'destroy').mockReturnValue(undefined)
    const engine = attach(video, 'master.m3u8', { channels: '2', maxHeight: 0 }, vi.fn())
    expect(engine.levels()).toEqual([
      { index: 0, height: 480 },
      { index: 1, height: 720 },
    ])
    expect(engine.currentLevel()).toBe(-1)
    hls.auto.mockReturnValue(false)
    expect(engine.currentLevel()).toBe(1)
    engine.setLevel(0)
    expect(hls.setLevel).toHaveBeenCalledWith(0)
    engine.destroy()
    expect(destroy).toHaveBeenCalledOnce()
  })
})

describe('engine with the platform player', () => {
  it('plays the playlist directly and reports its errors', () => {
    vi.spyOn(Hls, 'isSupported').mockReturnValue(false)
    const video = document.createElement('video')
    const onFatal = vi.fn<(message: string) => void>()
    const engine = attach(video, 'https://media.test/a.m3u8', { channels: '2', maxHeight: 720 }, onFatal)
    expect(video.src).toBe('https://media.test/a.m3u8')
    engine.setLevel(1)
    expect([engine.levels(), engine.currentLevel()]).toEqual([[], -1])
    video.dispatchEvent(new Event('error'))
    Object.defineProperty(video, 'error', { value: { code: 4 } })
    video.dispatchEvent(new Event('error'))
    expect(onFatal.mock.calls).toEqual([['native: ?'], ['native: 4']])
    engine.destroy()
    expect(video.hasAttribute('src')).toBe(false)
  })
})

describe('subtitles', () => {
  const srt =
    '\uFEFF1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Hello</i>\r\nthere\r\n\r\n2\r\n00:00:05 --> 00:00:06\r\n<b></b>\r\n\r\n3\r\n01:00:00,250 --> 01:00:02,000 align:start\r\nBye'

  it('parses SRT and WebVTT, dropping tags and empty cues', () => {
    expect(parseCues(srt)).toEqual([
      { start: 1.5, end: 3, text: 'Hello\nthere' },
      { start: 3600.25, end: 3602, text: 'Bye' },
    ])
    expect(parseCues('WEBVTT\n\n00:01.000 --> 00:02.000\nHi')).toEqual([{ start: 1, end: 2, text: 'Hi' }])
  })

  it('finds the cue on screen, including its edges', () => {
    const cues = [1, 3, 5].map((start) => ({ start, end: start + 1, text: `${start}` }))
    expect([0, 1, 2, 2.5, 3.5, 6, 7].map((t) => cueAt(cues, t)?.text)).toEqual([undefined, '1', '1', undefined, '3', '5', undefined])
  })

  it('downloads cues and refuses error pages', async () => {
    const fetch = vi.fn<() => Promise<Response>>().mockImplementation(async () => new Response(srt))
    vi.stubGlobal('fetch', fetch)
    await expect(loadCues('a.srt')).resolves.toHaveLength(2)
    fetch.mockResolvedValue(new Response('gone', { status: 404 }))
    await expect(loadCues('a.srt')).rejects.toThrow('subtitle 404')
    fetch.mockResolvedValue(new Response(' <html>'))
    await expect(loadCues('a.srt')).rejects.toThrow('subtitle 200')
  })
})
