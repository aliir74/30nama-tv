import { init, type UseFocusableConfig } from '@noriginmedia/norigin-spatial-navigation'
import { cleanup } from '@testing-library/react'
import { useLayoutEffect } from 'react'
import { afterEach, beforeEach, vi } from 'vitest'

// The real focus engine runs; the wrapper only writes each generated focus key on its element,
// so a test can move the remote's focus to an element it found by its text.
vi.mock('@noriginmedia/norigin-spatial-navigation', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@noriginmedia/norigin-spatial-navigation')>()
  const useFocusable = (config: UseFocusableConfig) => {
    const focusable = actual.useFocusable<object, HTMLElement | null>(config)
    useLayoutEffect(() => {
      focusable.ref.current?.setAttribute('data-focus-key', focusable.focusKey)
    })
    return focusable
  }
  return { ...actual, useFocusable }
})
init({ rtl: true })

// Node's own localStorage needs a file and jsdom's outlives a test, so each test gets a fresh one.
class MemoryStorage implements Storage {
  private items = new Map<string, string>()
  get length() {
    return this.items.size
  }
  clear() {
    this.items.clear()
  }
  getItem(key: string) {
    return this.items.get(key) ?? null
  }
  key(index: number) {
    return [...this.items.keys()][index] ?? null
  }
  removeItem(key: string) {
    this.items.delete(key)
  }
  setItem(key: string, value: string) {
    this.items.set(key, String(value))
  }
}

export function resetStorage() {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: new MemoryStorage() })
}
// Modules such as settings read storage while they load, before any beforeEach runs.
resetStorage()

function blocked(): never {
  throw new Error('tests are offline: stub this request')
}

beforeEach(() => {
  resetStorage()
  vi.stubGlobal('fetch', vi.fn(blocked))
  vi.stubGlobal('XMLHttpRequest', vi.fn(blocked))
  // jsdom has no layout or media engine.
  Element.prototype.scrollIntoView = vi.fn()
  Element.prototype.scrollTo = vi.fn()
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockReturnValue(undefined)
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockReturnValue(undefined)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})
