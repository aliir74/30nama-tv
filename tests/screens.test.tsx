import { fireEvent, screen } from '@testing-library/react'
import QRCode from 'qrcode'
import { describe, expect, it, vi } from 'vitest'
import { session } from '../src/api/client'
import { settings } from '../src/lib/settings'
import { logStore } from '../src/lib/log'
import type { ListSource } from '../src/nav/useStack'
import { Browse } from '../src/screens/Browse'
import { Filters } from '../src/screens/Filters'
import { Home } from '../src/screens/Home'
import { ListScreen } from '../src/screens/ListScreen'
import { Login } from '../src/screens/Login'
import { MyList } from '../src/screens/MyList'
import { Notifications } from '../src/screens/Notifications'
import { Profile } from '../src/screens/Profile'
import { Search } from '../src/screens/Search'
import { at, choose, click, envelope, flush, focus, mount, opened, page, refused, serve, title } from './support'

const quiet = { notification: { notifications: [] } }
const lastLog = () => logStore.snapshot().at(-1)

describe('Home', () => {
  it('opens a movie hero in the player, and a series hero on its page', async () => {
    const hero = title(1, { info: { year: 2024, age: 'PG' }, score: { imdb: { score: 8.1 } }, plot: { english: 'A plot' }, image: { cover: { jpg: 'c.jpg' } } })
    const server = serve({ ...quiet, home_stream: { hero_header: page(hero) }, continue_watching: page(title(9)) })
    const view = await mount((active) => <Home active={active} />)
    expect(screen.getByText('A plot')).toBeTruthy()
    expect(screen.getByText('IMDb 8.1')).toBeTruthy()
    await choose('▶ پخش')
    expect(document.querySelector('.home')?.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' })
    expect(opened()).toEqual({ name: 'player', id: 1 })
    view.unmount()

    hero.options.is_series = true
    hero.title.local = 'سریال'
    hero.plot = { local: 'داستان' }
    server.set('home_stream', { hero_header: page(hero), movies: page(title(2)) })
    await mount((active) => <Home active={active} />)
    await click('▶ پخش')
    expect(opened()).toEqual({ name: 'title', id: 1 })
  })

  it('opens details from rows and resumes from continue watching', async () => {
    serve({ ...quiet, home_stream: { hero_header: page(title(1)), movies: page(title(2)) }, continue_watching: page(title(9)) })
    await mount((active) => <Home active={active} />)
    await click('Title 9')
    expect(opened()).toEqual({ name: 'player', id: 9 })
    await click('Title 2')
    expect(opened()).toEqual({ name: 'title', id: 2 })
    await choose('جزئیات')
    expect(opened()).toEqual({ name: 'title', id: 1 })
  })

  it('works without a hero and reports a failed load', async () => {
    const server = serve({ ...quiet, home_stream: {}, continue_watching: page() })
    const view = await mount((active) => <Home active={active} />)
    expect(document.querySelector('.hero')).toBeNull()
    view.unmount()
    server.set('home_stream', refused('maintenance'))
    await mount((active) => <Home active={active} />)
    expect(screen.getByText('maintenance')).toBeTruthy()
  })
})

describe('Browse and the side menu', () => {
  const menu = {
    categories: [
      { id: 1, name: 'Movies', slug: 'movie', image: { webp: { thumb: 'm.webp' } } },
      { id: 2, name: 'Soon', slug: 'coming-soon' },
    ],
    genres: [
      { id: 3, name: 'Drama', slug: 'drama', image: { jpg: { thumb: 'd.jpg' } } },
      { id: 4, name: 'War', slug: 'war' },
    ],
  }

  it('hides categories that never stream and opens the others', async () => {
    serve({ notification: { notifications: [], total_unread: 3 }, menu })
    await mount((active) => <Browse active={active} />)
    expect(screen.queryByText('Soon')).toBeNull()
    expect(document.querySelector('.rail-badge')?.textContent).toBe('3')
    await choose('Movies')
    expect(opened()).toEqual({ name: 'list', title: 'Movies', source: { kind: 'archive', slug: 'movie' } })
    await click('Drama')
    expect(at('Drama').style.backgroundImage).toContain('d.jpg')
    await click('جستجوی پیشرفته')
    expect(opened()).toEqual({ name: 'filters' })
  })

  it('moves between sections but not to the current one', async () => {
    serve({ ...quiet, menu: refused('no menu') })
    await mount((active) => <Browse active={active} />)
    expect(screen.getByText('no menu')).toBeTruthy()
    const rail = (label: string) => screen.getByText(label, { selector: '.rail-label' })
    fireEvent.click(rail('دسته‌بندی‌ها'))
    await flush(1)
    expect(opened()).toBeNull()
    await focus(at('جستجو'))
    expect(document.querySelector('.rail')?.className).toContain('open')
    fireEvent.click(rail('جستجو'))
    await flush(1)
    expect(opened()).toEqual({ name: 'search' })
  })
})

describe('Filters', () => {
  const option = (name: string, value: string | number = name) => ({ name, value })
  const parameters = {
    type: [option('Series')],
    genre: [option('Drama'), option('War')],
    imdb_rate: [9, 8, 7, 6, 5, 4, 3].map((n) => option(`Rate ${n}`, n)),
    country: Array.from({ length: 20 }, (_, i) => option(`Country ${i}`)),
    language: [],
    min_year: 1890,
    max_year: 2026,
  }
  const chosen = (params: object) => ({ name: 'list', title: 'نتایج جستجوی پیشرفته', source: { kind: 'filter', params } })

  it('builds a query from the chosen chips and clears it', async () => {
    serve({ advanced_search_parameters: parameters })
    await mount((active) => <Filters active={active} />)
    expect(screen.queryByText('Rate 3')).toBeNull()
    expect(screen.queryByText('Country 16')).toBeNull()
    await click('نمایش نتایج')
    expect(opened()).toEqual(chosen({ stream: 'true' }))
    await choose('Series')
    for (const chip of ['Drama', 'War', 'Rate 8', 'دهه ۱۹۹۰', 'Country 1']) await click(chip)
    await click(/✓ War/)
    await click('نمایش نتایج')
    expect(opened()).toEqual(
      chosen({ stream: 'true', type: ['Series'], genre: ['Drama'], country: ['Country 1'], imdb_rate: 8, min_year: 1990, max_year: 1999 }),
    )
    await click(/✓ Rate 8/)
    await click(/✓ دهه ۱۹۹۰/)
    await click('نمایش نتایج')
    expect(opened()).toEqual(chosen({ stream: 'true', type: ['Series'], genre: ['Drama'], country: ['Country 1'] }))
    await click('پاک کردن')
    await click('نمایش نتایج')
    expect(opened()).toEqual(chosen({ stream: 'true' }))
  })

  it('reports a failed load', async () => {
    serve({ advanced_search_parameters: refused('no filters') })
    await mount((active) => <Filters active={active} />)
    expect(screen.getByText('no filters')).toBeTruthy()
  })
})

describe('ListScreen', () => {
  const show = (source: ListSource, name = 'Name') => mount((active) => <ListScreen title={name} source={source} active={active} routeKey="k" />)

  it('lists a category, changes the order and opens a title', async () => {
    const server = serve({ archive: page(title(4)) })
    await show({ kind: 'archive', slug: 'drama' }, 'درام')
    await click('جدیدترین')
    await flush(10)
    await click('مرتبط‌ترین')
    expect(server.of('archive').map((f) => [f.slugs, f.orderby])).toEqual([
      ['drama', 'relevant'],
      ['drama', 'year'],
    ])
    await click('Title 4')
    expect(opened()).toEqual({ name: 'title', id: 4 })
  })

  it.each<[ListSource, object, string | null]>([
    [{ kind: 'filter', params: { type: ['series'] } }, { type: ['series'] }, null],
    [{ kind: 'person', role: 'actor', name: 'Ann', imdb: 'nm1' }, { actor: 'nm1', stream: 'true' }, 'آثار بازیگر'],
    [{ kind: 'person', role: 'director', name: 'Ann' }, { director: 'Ann', stream: 'true' }, 'آثار کارگردان'],
  ])('searches for %o', async (source, parameters, kicker) => {
    const server = serve({ advanced_search: page() })
    await show(source)
    expect(JSON.parse(server.of('advanced_search')[0]?.parameters ?? '')).toEqual(parameters)
    expect(document.querySelector('.page-kicker')?.textContent ?? null).toBe(kicker)
  })
})

describe('Login', () => {
  const qr = { code: 'abc', url: 'https://auth.test/abc' }

  it('shows the code and signs in once it is approved', async () => {
    const server = serve({ qrlogin_code: qr, qrlogin_login: refused('CODE_NOT_USED') })
    const onLoggedIn = vi.fn()
    await mount(() => <Login onLoggedIn={onLoggedIn} />)
    await vi.waitFor(() => expect(screen.getByText(qr.url)).toBeTruthy())
    await flush(5000)
    expect(onLoggedIn).not.toHaveBeenCalled()
    server.set('qrlogin_login', new Error('offline'))
    await flush(5000)
    expect(lastLog()).toMatchObject({ step: 'qrlogin_login', ok: false, detail: 'offline' })
    server.set('qrlogin_login', { token: 'secret' })
    await flush(5000)
    expect(onLoggedIn).toHaveBeenCalledOnce()
    expect(session.get()).toBe('secret')
    await flush(70_000)
    expect(server.of('qrlogin_login')).toHaveLength(3)
    expect(server.of('qrlogin_code')).toHaveLength(1)
  })

  it('replaces an expired code, or on request', async () => {
    const server = serve({ qrlogin_code: qr, qrlogin_login: refused('CODE_NOT_USED') })
    await mount(() => <Login onLoggedIn={vi.fn()} />)
    await vi.waitFor(() => expect(screen.getByText(qr.url)).toBeTruthy())
    await flush(60_000)
    expect(server.of('qrlogin_code')).toHaveLength(2)
    await click('کد جدید')
    expect(server.of('qrlogin_code')).toHaveLength(3)
  })

  it('shows why a code could not be made', async () => {
    serve({ qrlogin_code: refused('blocked') })
    const view = await mount(() => <Login onLoggedIn={vi.fn()} />)
    expect(screen.getByText('blocked')).toBeTruthy()
    view.unmount()
    serve({ qrlogin_code: qr })
    vi.spyOn(QRCode, 'toDataURL').mockImplementation(() => Promise.reject('not an Error'))
    await mount(() => <Login onLoggedIn={vi.fn()} />)
    expect(screen.getByText('خطا')).toBeTruthy()
  })

  it('drops answers that arrive after leaving', async () => {
    const waiting: ((v: unknown) => void)[] = []
    const later = () => new Promise((resolve) => waiting.push(resolve))
    const server = serve({ qrlogin_code: later, qrlogin_login: later })
    const onLoggedIn = vi.fn()
    const arrive = async (value: unknown) => {
      waiting.shift()?.(value)
      await flush(10)
    }
    ;(await mount(() => <Login onLoggedIn={onLoggedIn} />)).unmount()
    await arrive(qr)
    ;(await mount(() => <Login onLoggedIn={onLoggedIn} />)).unmount()
    await arrive({ raw: envelope(null, { success: false }) })
    const view = await mount(() => <Login onLoggedIn={onLoggedIn} />)
    await arrive(qr)
    await vi.waitFor(() => expect(screen.getByText(qr.url)).toBeTruthy())
    await flush(5000)
    view.unmount()
    await arrive({ token: 'late' })
    expect(server.of('qrlogin_login')).toHaveLength(1)
    expect(onLoggedIn).not.toHaveBeenCalled()
    expect(session.get()).toBeNull()
  })
})

describe('MyList', () => {
  it('opens list titles directly and offers choices for unfinished ones', async () => {
    const unfinished = title(3, { data: { id: 3, time: 10, progress: 5, episode_title: 'E4' } })
    const server = serve({ ...quiet, user_list: page(title(1)), continue_watching: page(unfinished, title(5)), continue_watching_dismiss: true })
    await mount((active) => <MyList active={active} />)
    await click('Title 1')
    expect(opened()).toEqual({ name: 'title', id: 1 })
    await click('علاقه‌مندی‌ها')
    await flush(10)
    expect(server.of('user_list').map((f) => f.group)).toEqual(['watchlist', 'favorite'])
    await click('ادامه تماشا')
    await flush(10)
    await click('Title 3')
    expect(screen.getByText('Title 3 · E4')).toBeTruthy()
    await click('▶ ادامه پخش')
    expect(opened()).toEqual({ name: 'player', id: 3 })
    await click('Title 5')
    expect(screen.getByText('Title 5', { selector: 'h2' })).toBeTruthy()
    await click('جزئیات')
    expect(opened()).toEqual({ name: 'title', id: 5 })
  })

  it('removes an unfinished title and refreshes, even when the server fails', async () => {
    const server = serve({ ...quiet, user_list: page(), continue_watching: page(title(3)), continue_watching_dismiss: true })
    await mount((active) => <MyList active={active} />)
    await click('ادامه تماشا')
    await flush(10)
    for (const [index, ok] of [true, false].entries()) {
      if (!ok) server.set('continue_watching_dismiss', new Response('<html>'))
      await click('Title 3')
      await click('حذف از ادامه تماشا')
      await flush(10)
      expect(lastLog()).toMatchObject({ step: 'continue_watching_dismiss', ok })
      expect(server.of('continue_watching')).toHaveLength(index + 2)
    }
    expect(server.of('continue_watching_dismiss')).toEqual([{ id: '3' }, { id: '3' }])
  })
})

describe('Notifications', () => {
  it('marks unread items as read and opens their title', async () => {
    const server = serve({
      notification: {
        notifications: [
          { id: 1, title: 'New', text: 'Body', date: '1405', post_id: 7 },
          { id: 2, title: 'Seen', message: 'Old', date: { j: '1404', g: '2025' }, read: 1 },
          { id: 3, title: 'Gregorian', content: 'C', date: { g: '2024' } },
          { id: 4, title: 'Bare' },
        ],
      },
      notification_read: true,
    })
    await mount((active) => <Notifications active={active} />)
    expect([...document.querySelectorAll('.notif-date')].map((d) => d.textContent)).toEqual(['1405', '1404', '2024', ''])
    await click('Seen')
    expect(server.of('notification_read')).toEqual([])
    await choose('New')
    await flush(10)
    expect(opened()).toEqual({ name: 'title', id: 7 })
    expect(server.of('notification_read')).toEqual([{ notification_id: '1' }])
    expect(server.of('notification').length).toBeGreaterThan(1)
    server.set('notification_read', new Response('<html>'))
    await click('Bare')
    await flush(10)
    expect(lastLog()).toMatchObject({ step: 'notification_read', ok: false })
  })

  it('says when there are none, or why they are missing', async () => {
    const server = serve({ notification: { notifications: [] } })
    ;(await mount((active) => <Notifications active={active} />)).unmount()
    const view = await mount((active) => <Notifications active={active} />)
    expect(screen.getByText('اعلان تازه‌ای ندارید.')).toBeTruthy()
    view.unmount()
    server.set('notification', refused('no notices'))
    await mount((active) => <Notifications active={active} />)
    expect(screen.getByText('no notices')).toBeTruthy()
  })
})

describe('Profile', () => {
  const user = { user_id: 1, user_name: 'viewer', user_type: 'golden', user_allowed_to_stream: true }

  it('shows the account and saves each setting', async () => {
    serve({ ...quiet, user: { ...user, user_avatar: 'a.png', user_expire: { days: 12, j: '1405/01/02 10:00' } } })
    await mount((active) => <Profile active={active} />)
    expect(document.querySelector('.meta')?.textContent).toBe('اشتراک طلایی12 روز باقی‌ماندهتا 1405/01/02')
    const avatar = document.querySelector<HTMLElement>('.avatar')
    if (!avatar) throw new Error('no avatar')
    fireEvent.error(avatar)
    expect(avatar.style.display).toBe('none')
    await choose('انگلیسی')
    await click('بزرگ')
    await click(/۶ کاناله/)
    await click('720p')
    expect(settings.get()).toEqual({ subLang: 'en', subSize: 'l', audio: '6', quality: 720 })
    expect(at('720p').className).toContain('selected')
  })

  it('shows an unknown plan as it is and warns when streaming is off', async () => {
    serve({ ...quiet, user: { ...user, user_type: 'gift', user_allowed_to_stream: false, user_expire: { days: 1 } } })
    await mount((active) => <Profile active={active} />)
    expect(document.querySelector('.meta')?.textContent).toBe('اشتراک gift1 روز باقی‌ماندهپخش آنلاین برای این حساب فعال نیست')
  })

  it.each([true, false])('signs out after a confirmation (server answers: %s)', async (answers) => {
    const reload = vi.fn()
    vi.stubGlobal('location', { reload })
    session.set('secret')
    serve({ ...quiet, user, logout: answers ? true : new Response('<html>') })
    await mount((active) => <Profile active={active} />)
    await click('خروج از حساب')
    await click('انصراف')
    expect(session.get()).toBe('secret')
    await click('خروج از حساب')
    await click('خروج')
    await flush(10)
    expect(session.get()).toBeNull()
    expect(reload).toHaveBeenCalledOnce()
  })
})

describe('Search', () => {
  it('searches after a pause and only from three letters', async () => {
    const server = serve({ ...quiet, search: page(title(8)) })
    await mount((active) => <Search active={active} />)
    await click('EN')
    for (const key of ['d', 'u']) await click(key)
    await flush(500)
    expect(server.of('search')).toEqual([])
    await click('n')
    await flush(400)
    expect(server.of('search')).toEqual([])
    await flush(100)
    await flush(10)
    expect(server.of('search')).toEqual([{ query: 'dun', streamonly: 'true', page: '1' }])
    await click('Title 8')
    expect(opened()).toEqual({ name: 'title', id: 8 })
  })
})
