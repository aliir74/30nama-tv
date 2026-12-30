import { describe, expect, it, vi } from 'vitest'
import { log, logStore } from '../src/lib/log'
import { blockNativeArrowScroll, exitApp, isTizen, registerTvKeys, setScreenSaver } from '../src/lib/tv'

const freshSettings = async () => {
  vi.resetModules()
  return (await import('../src/lib/settings')).settings
}

describe('settings', () => {
  const defaults = { subLang: 'fa', subSize: 'm', audio: '2', quality: 0 }

  it('starts from the defaults and persists partial changes until unsubscribed', async () => {
    const settings = await freshSettings()
    expect(settings.get()).toEqual(defaults)
    const notify = vi.fn()
    const unsubscribe = settings.subscribe(notify)
    settings.set({ quality: 720 })
    expect(notify).toHaveBeenCalledOnce()
    expect(JSON.parse(localStorage.getItem('30nama.settings') ?? '')).toEqual({ ...defaults, quality: 720 })
    unsubscribe()
    settings.set({ audio: '6' })
    expect(notify).toHaveBeenCalledOnce()
    expect((await freshSettings()).get()).toEqual({ ...defaults, quality: 720, audio: '6' })
  })

  it.each(['fa', 'en', 'off'])('keeps the subtitle language %s saved by an older version', async (lang) => {
    localStorage.setItem('30nama.subLang', lang)
    expect((await freshSettings()).get().subLang).toBe(lang)
  })

  it('ignores an unknown legacy language and lets new settings win over the legacy key', async () => {
    localStorage.setItem('30nama.subLang', 'de')
    expect((await freshSettings()).get().subLang).toBe('fa')
    localStorage.setItem('30nama.subLang', 'en')
    localStorage.setItem('30nama.settings', '{"subLang":"off"}')
    expect((await freshSettings()).get().subLang).toBe('off')
  })

  it('falls back to the defaults when the stored value is damaged', async () => {
    localStorage.setItem('30nama.settings', '{')
    expect((await freshSettings()).get()).toEqual(defaults)
  })
})

describe('log', () => {
  it('keeps the newest 60 lines and shortens long details', () => {
    const notify = vi.fn()
    const stop = logStore.subscribe(notify)
    for (let i = 0; i < 61; i++) log(`step ${i}`, true)
    expect(notify).toHaveBeenCalledTimes(61)
    stop()
    log('failed', false, new Error('x'.repeat(200)))
    log('count', true, 42)
    expect(notify).toHaveBeenCalledTimes(61)
    const lines = logStore.snapshot()
    expect(lines).toHaveLength(60)
    expect(lines[0]).toMatchObject({ step: 'step 3', ok: true, detail: undefined })
    expect(lines.at(-2)).toMatchObject({ ok: false, detail: 'x'.repeat(160) })
    expect(lines.at(-1)?.detail).toBe('42')
  })
})

describe('TV platform', () => {
  it('does nothing in a desktop browser', () => {
    expect(isTizen()).toBe(false)
    expect(() => {
      registerTvKeys()
      setScreenSaver(true)
      exitApp()
    }).not.toThrow()
  })

  it('registers every key it can and exits through Tizen', () => {
    const registerKey = vi.fn((name: string) => {
      if (name === 'MediaPlay') throw new Error('unknown key')
    })
    const exit = vi.fn()
    vi.stubGlobal('tizen', { tvinputdevice: { registerKey }, application: { getCurrentApplication: () => ({ exit }) } })
    expect(isTizen()).toBe(true)
    registerTvKeys()
    expect(registerKey).toHaveBeenCalledTimes(9)
    expect(registerKey).toHaveBeenLastCalledWith('ColorF0Red')
    exitApp()
    expect(exit).toHaveBeenCalledOnce()
  })

  it('switches the screensaver and tolerates firmware that refuses', () => {
    const set = vi.fn<(state: number) => void>()
    vi.stubGlobal('webapis', { appcommon: { setScreenSaver: set, AppCommonScreenSaverState: { SCREEN_SAVER_OFF: 0, SCREEN_SAVER_ON: 1 } } })
    setScreenSaver(false)
    setScreenSaver(true)
    expect(set.mock.calls).toEqual([[0], [1]])
    set.mockImplementation(() => {
      throw new Error('denied')
    })
    expect(() => setScreenSaver(true)).not.toThrow()
  })

  it('stops the browser from scrolling on arrows only', () => {
    blockNativeArrowScroll()
    const prevented = [36, 37, 40, 41].map((keyCode) => !window.dispatchEvent(new KeyboardEvent('keydown', { keyCode, cancelable: true })))
    expect(prevented).toEqual([false, true, true, false])
  })
})
