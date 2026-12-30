import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Title } from '../src/api/types'
import { logStore } from '../src/lib/log'
import { TitleScreen } from '../src/screens/TitleScreen'
import { choose, click, file, flush, mount, opened, refused, serve, title } from './support'

const lists = (watchlist: number[] = [], favorite: number[] = []) => ({ watchlist: { post: watchlist }, favorite: { post: favorite } })
const show = () => mount((active) => <TitleScreen id={1} active={active} />)
const series = (over: Partial<Title> = {}) => {
  const t = title(1, over)
  t.options.is_series = true
  return t
}

describe('TitleScreen', () => {
  it('shows every known fact and opens people', async () => {
    const people = (role: string, n: number) => Array.from({ length: n }, (_, i) => ({ name: `${role} ${i}`, imdb: `nm${i}` }))
    const full = title(1, {
      title: { english: 'Dune', local: 'تل‌ماسه' },
      info: { year: 2020, year_end: 2024, time: { default: 90 }, age: 'PG' },
      score: { imdb: { score: 8 }, '30nama': { score: 9 } },
      genre: ['Drama', { name: 'War', slug: 'war' }],
      plot: { local: 'داستان' },
      air: { next_episode_caption: 'Next', next_episode_date: { j: '1405/01/01' } },
      crew: { director: people('Director', 3) },
      cast: people('Actor', 6),
    })
    full.options.persian_subtitle = true
    serve({ single: full, user_mylist: lists() })
    await show()
    expect(document.querySelector('.meta')?.textContent).toBe('2020–202490 دقیقهPGIMDb 8سی‌نما 9زیرنویس فارسی')
    expect(document.querySelector('.genres')?.textContent).toBe('Drama، War')
    expect(document.querySelector('.air')?.textContent).toBe('Next: 1405/01/01')
    expect(screen.queryByText('Director 2')).toBeNull()
    expect(screen.queryByText('Actor 5')).toBeNull()
    await choose('Director 0')
    expect(opened()).toEqual({ name: 'list', title: 'Director 0', source: { kind: 'person', role: 'director', name: 'Director 0', imdb: 'nm0' } })
    await click('Actor 1')
    expect(opened()).toMatchObject({ source: { role: 'actor', name: 'Actor 1' } })
    await click('▶ پخش')
    expect(opened()).toEqual({ name: 'player', id: 1 })
  })

  it('explains why a title cannot play', async () => {
    const t = title(1, { info: { year: 2020 }, plot: { english: 'Plot' } })
    t.options.stream = false
    const server = serve({ single: t, user_mylist: lists() })
    const view = await show()
    await click('پخش آنلاین ندارد')
    expect(opened()).toBeNull()
    expect(document.querySelector('.meta')?.textContent).toBe('2020')
    view.unmount()
    t.options.coming_soon = true
    await show()
    expect(screen.getByText('به‌زودی')).toBeTruthy()
    expect(server.of('stream')).toEqual([])
  })

  it('reports a failed load', async () => {
    serve({ single: refused('not found'), user_mylist: lists() })
    await show()
    expect(screen.getByText('not found')).toBeTruthy()
  })

  it('resumes the saved episode and switches seasons', async () => {
    const hls = [
      file(11, { info: { episode_number: 1, episode_name: 'Pilot' } }),
      file(12, { info: { episode: 'two' } }),
      file(21, { info: { season: 2, episode_number: 1, episode_name: 'Return' } }),
    ]
    serve({
      single: series(),
      user_mylist: lists(),
      stream: { hls, continue_watching: { post_id: 1, file_id: 21, time: 30, season: 2, episode_name: 'S2 E1' } },
    })
    await show()
    expect(document.querySelector('.episode.current')?.textContent).toBe('1Return')
    await click('▶ ادامه S2 E1')
    expect(opened()).toEqual({ name: 'player', id: 1, fileId: 21 })
    await choose('فصل 1')
    await choose('two')
    expect(opened()).toEqual({ name: 'player', id: 1, fileId: 12 })
    await click('Pilot')
    expect(opened()).toEqual({ name: 'player', id: 1, fileId: 11 })
  })

  it('falls back to the first season, even when the saved one is unknown', async () => {
    const server = serve({ single: series(), user_mylist: lists(), stream: { hls: [file(31, { info: { season: 3, episode_name: 'Three' } })] } })
    const view = await show()
    expect(screen.getByText('Three')).toBeTruthy()
    view.unmount()
    server.set('stream', {
      hls: [file(31, { info: { season: 3, episode_name: 'Three' } })],
      continue_watching: { post_id: 1, file_id: 99, time: 5, season: 9 },
    })
    const second = await show()
    expect(screen.queryByText('Three')).toBeNull()
    expect(screen.getByText('▶ ادامه', { exact: false })).toBeTruthy()
    second.unmount()
    server.set('stream', { hls: [] })
    await show()
    expect(document.querySelector('.episodes')).toBeNull()
  })

  it('flips a list at once and lets the server settle it', async () => {
    const saved: Record<'watchlist' | 'favorite', number[]> = { watchlist: [], favorite: [1] }
    const server = serve({
      single: title(1),
      user_mylist: () => lists(saved.watchlist, saved.favorite),
      user_list: (form: Record<string, string>) => {
        const group = form.group === 'favorite' ? 'favorite' : 'watchlist'
        saved[group] = saved[group].length ? [] : [1]
        return true
      },
    })
    await show()
    await click('+ لیست تماشا')
    expect(screen.getByText('✓ در لیست تماشا')).toBeTruthy()
    await click('♥ علاقه‌مندی')
    await flush(10)
    expect(screen.getByText('♡ علاقه‌مندی')).toBeTruthy()
    expect(server.of('user_list')).toEqual([
      { action: 'add', group: 'watchlist', post_id: '1' },
      { action: 'add', group: 'favorite', post_id: '1' },
    ])
    server.set('user_list', new Response('<html>'))
    await click('✓ در لیست تماشا')
    await flush(10)
    expect(logStore.snapshot().at(-1)).toMatchObject({ step: 'list watchlist', ok: false })
    expect(screen.getByText('✓ در لیست تماشا')).toBeTruthy()
  })

  it('still sends the change when the lists never loaded', async () => {
    const server = serve({ single: title(1), user_mylist: refused('down'), user_list: true })
    await show()
    await click('+ لیست تماشا')
    expect(server.of('user_list')).toHaveLength(1)
  })
})
