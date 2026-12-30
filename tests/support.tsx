import { setFocus } from '@noriginmedia/norigin-spatial-navigation'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { expect, vi } from 'vitest'
import type { StreamItem, Title } from '../src/api/types'
import { StackProvider } from '../src/nav/stack'

type Form = Record<string, string>

export const envelope = (result: unknown, over: object = {}) => ({ status: 200, success: true, error: false, msg: null, result, ...over })
export const refused = (msg: string | null, status = 200) => ({ raw: envelope(null, { success: false, msg, status }) })

// A stand-in for the vendor API, reached through the app's own client. Each action answers with its
// `result`, with { raw } for a whole envelope, or by throwing. Unlisted actions fail the request.
export function serve(actions: Record<string, unknown>) {
  const calls: { action: string; form: Form; headers: Headers }[] = []
  const table = { ...actions }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const action = url.slice(url.lastIndexOf('/') + 1)
    const form: Form = init?.body instanceof URLSearchParams ? Object.fromEntries(init.body) : {}
    calls.push({ action, form, headers: new Headers(init?.headers) })
    if (!(action in table)) throw new Error(`unexpected request: ${url}`)
    const answer = table[action]
    const value: unknown = typeof answer === 'function' ? await answer(form) : answer
    if (value instanceof Error) throw value
    if (value instanceof Response) return value
    const raw = typeof value === 'object' && value !== null && 'raw' in value ? value.raw : envelope(value)
    return new Response(JSON.stringify(raw))
  })
  return {
    calls,
    set: (action: string, answer: unknown) => (table[action] = answer),
    of: (action: string) => calls.filter((c) => c.action === action).map((c) => c.form),
  }
}

export const title = (id: number, over: Partial<Title> = {}): Title => ({
  id,
  post_type: 'title',
  options: { title_type: 'movie', stream: true, is_series: false, persian_subtitle: false, coming_soon: false, free_stream: false },
  info: {},
  title: { english: `Title ${id}`, local: null },
  ...over,
})
export const page = (...posts: Title[]) => ({ posts, page: 1, pages: 1 })

export const file = (
  file_id: number,
  over: { info?: Partial<StreamItem['info']>; file?: Partial<StreamItem['file']>; options?: Partial<StreamItem['options']> } = {},
): StreamItem => ({
  info: { file_id, ...over.info },
  file: { m3u8: [{ label: 'auto', default: `https://media.test/${file_id}.m3u8` }], ...over.file },
  options: { token: `token-${file_id}`, ...over.options },
})

export const flush = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })

// Renders one screen as the app does. Routes it opens show as JSON in place of their screen.
export async function mount(ui: (active: boolean) => ReactNode) {
  vi.useFakeTimers()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(
    <QueryClientProvider client={client}>
      <StackProvider root={{ name: 'home' }} render={(r, active) => (r.name === 'home' ? ui(active) : <output>{JSON.stringify(r)}</output>)} />
    </QueryClientProvider>,
  )
  await flush(10)
  return { ...view, client }
}
export const opened = (): unknown => {
  const all = screen.queryAllByRole('status', { hidden: true })
  const last = all.at(-1)
  return last ? JSON.parse(last.textContent ?? '') : null
}

export const RED = 403
export const [LEFT, UP, RIGHT, DOWN, ENTER, BACK] = [37, 38, 39, 40, 13, 10009]
export async function press(keyCode: number, target: Element | Window = window) {
  const notPrevented = fireEvent.keyDown(target, { keyCode })
  fireEvent.keyUp(target, { keyCode })
  await flush(1)
  return !notPrevented
}
export const at = (text: string | RegExp) => {
  const el = screen.getByText(text, { ignore: 'output' }).closest('[data-focus-key]')
  if (!(el instanceof HTMLElement)) throw new Error(`${String(text)} cannot take focus`)
  return el
}
export async function focus(el: HTMLElement) {
  await act(async () => {
    await setFocus(el.dataset.focusKey ?? '')
  })
  await flush(1)
  expect(el.className).toContain('focused')
}
// Moves the remote's focus onto the element and presses OK.
export async function choose(text: string | RegExp) {
  const el = at(text)
  await focus(el)
  await press(ENTER)
}
export async function click(text: string | RegExp) {
  fireEvent.click(at(text))
  await flush(1)
}
