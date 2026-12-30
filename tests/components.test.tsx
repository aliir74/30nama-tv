import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { Button } from '../src/components/Button'
import { Grid } from '../src/components/Grid'
import { Keyboard } from '../src/components/Keyboard'
import { Row } from '../src/components/Row'
import { Screen } from '../src/components/Screen'
import { Sheet } from '../src/components/Sheet'
import { useStack } from '../src/nav/useStack'
import { at, BACK, choose, click, DOWN, ENTER, flush, focus, mount, opened, page, press, title } from './support'

const focused = () => document.querySelector('.focused')?.textContent

describe('Button', () => {
  it('reacts to the remote and the pointer, and scrolls itself into view', async () => {
    const onPress = vi.fn()
    const onFocus = vi.fn()
    await mount(() => (
      <>
        <Button onPress={onPress}>One</Button>
        <Button onPress={onPress} onFocus={onFocus} variant="primary">
          Two
        </Button>
      </>
    ))
    await choose('One')
    expect(at('One').scrollIntoView).toHaveBeenCalledOnce()
    await focus(at('Two'))
    expect(onFocus).toHaveBeenCalledOnce()
    expect(at('Two').scrollIntoView).toHaveBeenCalledOnce()
    await click('Two')
    expect(onPress).toHaveBeenCalledTimes(2)
  })
})

describe('Screen', () => {
  it('waits for its first target, and later returns to the last focused child', async () => {
    function Late() {
      const [ready, setReady] = useState(false)
      const { push } = useStack()
      return (
        <>
          <Button onPress={() => push({ name: 'search' })}>Leave</Button>
          <Button onPress={() => setReady(true)}>Load</Button>
          {ready && (
            <Button focusKey="late" onPress={vi.fn()}>
              Late
            </Button>
          )}
        </>
      )
    }
    await mount((active) => (
      <Screen id="late-screen" active={active} initialFocus="late">
        <Late />
      </Screen>
    ))
    expect(focused()).toBeUndefined()
    await click('Load')
    await flush(200)
    expect(focused()).toBe('Late')
    await focus(at('Load'))
    await click('Leave')
    await flush(10)
    expect(opened()).toEqual({ name: 'search' })
    await press(BACK)
    await flush(10)
    expect(opened()).toBeNull()
    expect(focused()).toBe('Load')
  })

  it('stops waiting after four seconds and takes what is there', async () => {
    await mount((active) => (
      <Screen id="fallback" active={active} initialFocus="never">
        <Button onPress={vi.fn()}>Only</Button>
      </Screen>
    ))
    await flush(3900)
    expect(focused()).toBeUndefined()
    await flush(200)
    expect(focused()).toBe('Only')
  })
})

describe('stack', () => {
  function Links() {
    const { push, replace, back, navigate, depth } = useStack()
    return (
      <>
        <Button onPress={() => push({ name: 'title', id: 1 })}>push {depth}</Button>
        <Button onPress={() => replace({ name: 'title', id: 2 })}>replace</Button>
        <Button onPress={back}>back</Button>
        <Button onPress={() => navigate('search')}>section</Button>
        <Button onPress={() => navigate('home')}>home</Button>
        <input aria-label="field" />
      </>
    )
  }

  it('pushes, replaces, goes back and jumps between sections', async () => {
    await mount(() => <Links />)
    await click('back')
    expect(opened()).toBeNull()
    await click('push 1')
    expect(opened()).toEqual({ name: 'title', id: 1 })
    await click('back')
    await click('push 1')
    await click('push 2')
    await click('section')
    expect(screen.getAllByRole('status', { hidden: true })).toHaveLength(1)
    expect(opened()).toEqual({ name: 'search' })
    await click('home')
    expect(opened()).toBeNull()
    await click('replace')
    expect(opened()).toEqual({ name: 'title', id: 2 })
  })

  it('leaves the app with Back on home, but lets a text field keep Backspace', async () => {
    const exit = vi.fn()
    vi.stubGlobal('tizen', { application: { getCurrentApplication: () => ({ exit }) } })
    await mount(() => <Links />)
    await expect(press(8, screen.getByLabelText('field'))).resolves.toBe(false)
    expect(exit).not.toHaveBeenCalled()
    await expect(press(8, at('back'))).resolves.toBe(true)
    expect(exit).toHaveBeenCalled()
  })

  it('refuses to work outside its provider', () => {
    vi.spyOn(console, 'error').mockReturnValue(undefined)
    expect(() => render(<Links />)).toThrow('useStack outside StackProvider')
  })
})

describe('Keyboard', () => {
  it('types, edits and switches layouts', async () => {
    const seen = vi.fn()
    function Host() {
      const [value, setValue] = useState('')
      seen(value)
      return <Keyboard value={value} onChange={setValue} focusKey="kb" />
    }
    await mount(() => <Host />)
    const typed = () => seen.mock.lastCall?.[0] as unknown
    await choose('فاصله')
    expect(typed()).toBe('')
    await choose('ب')
    await click('فاصله')
    await click('فاصله')
    expect(typed()).toBe('ب ')
    await click('نیم‌فاصله')
    expect(typed()).toBe('ب \u200c')
    await click('⌫')
    await click('EN')
    await click('q')
    expect(typed()).toBe('ب q')
    await click('۱۲۳')
    await click('7')
    expect(typed()).toBe('ب q7')
    await click('abc')
    expect(screen.getByText('ب')).toBeTruthy()
    await click('EN')
    await click('فا')
    await click('پاک')
    expect(typed()).toBe('')
  })
})

describe('Row', () => {
  it('shows nothing without titles', async () => {
    await mount(() => <Row title="Empty" items={[]} onOpen={vi.fn()} />)
    expect(screen.queryByText('Empty')).toBeNull()
  })

  it('shows progress, badges and captions, and opens a card', async () => {
    const onOpen = vi.fn()
    const movie = title(1, { title: { english: 'One', local: 'یک' } })
    movie.options.persian_subtitle = true
    const episode = title(2, { data: { id: 9, time: 5, progress: '140', episode_title: 'S1 E2' }, image: { poster: { jpg: { medium: 'p.jpg' } } } })
    await mount(() => <Row title="Row" items={[movie, episode]} onOpen={onOpen} />)
    expect(screen.getByText('زیرنویس')).toBeTruthy()
    expect(screen.getByText('S1 E2')).toBeTruthy()
    expect([...document.querySelectorAll<HTMLElement>('.card-progress div')].map((d) => d.style.width)).toEqual(['100%'])
    await choose('یک')
    expect(onOpen).toHaveBeenLastCalledWith(movie)
    expect(document.querySelector('.row')?.scrollIntoView).toHaveBeenCalledTimes(2)
    await click('Title 2')
    expect(onOpen).toHaveBeenLastCalledWith(episode)
    const poster = at('Title 2').querySelector('img')
    if (!poster) throw new Error('no poster')
    fireEvent.error(poster)
    expect(poster.style.visibility).toBe('hidden')
  })
})

describe('Grid', () => {
  it('loads the next page once focus nears the end', async () => {
    const fetchPage = vi.fn(async (n: number) => ({ ...page(title(n * 10), title(n * 10 + 1), title(n * 10 + 2)), pages: 2 }))
    await mount(() => <Grid queryKey={['g']} fetchPage={fetchPage} onOpen={vi.fn()} columns={1} focusKey="g" autoFocus />)
    expect(focused()).toBe('Title 10')
    expect(fetchPage).toHaveBeenCalledTimes(1)
    await focus(at('Title 12'))
    await flush(10)
    expect(fetchPage.mock.calls).toEqual([[1], [2]])
    await focus(at('Title 22'))
    await flush(10)
    expect(fetchPage).toHaveBeenCalledTimes(2)
  })

  it('stops paging after an empty page and says when nothing was found', async () => {
    const fetchPage = vi.fn(async () => ({ posts: [], pages: 3 }))
    await mount(() => <Grid queryKey={['g']} fetchPage={fetchPage} onOpen={vi.fn()} />)
    expect(screen.getByText('چیزی پیدا نشد')).toBeTruthy()
    expect(fetchPage).toHaveBeenCalledOnce()
  })

  it('shows a spinner while loading, then the error', async () => {
    let fail: (e: Error) => void = () => undefined
    await mount(() => <Grid queryKey={['g']} fetchPage={() => new Promise((_, reject) => (fail = reject))} onOpen={vi.fn()} />)
    expect(document.querySelector('.spinner')).toBeTruthy()
    fail(new Error('down'))
    await flush(10)
    expect(screen.getByText('down')).toBeTruthy()
  })

  it('asks for nothing while disabled', async () => {
    const fetchPage = vi.fn(async () => page())
    await mount(() => <Grid queryKey={['g']} fetchPage={fetchPage} onOpen={vi.fn()} enabled={false} />)
    expect(fetchPage).not.toHaveBeenCalled()
    expect(document.querySelector('.spinner')).toBeNull()
  })
})

describe('Sheet', () => {
  it('takes focus, runs one action and gives focus back to its opener', async () => {
    const run = vi.fn()
    function Host() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <Button onPress={() => setOpen(true)}>Open</Button>
          {open && (
            <Sheet
              id="sheet"
              title="Sure?"
              onClose={() => setOpen(false)}
              actions={[
                { label: 'Yes', onPress: run },
                { label: 'No', onPress: vi.fn() },
              ]}
            />
          )}
        </>
      )
    }
    await mount(() => <Host />)
    await choose('Open')
    await flush(10)
    expect(focused()).toBe('Yes')
    await press(DOWN)
    await press(BACK)
    await flush(10)
    expect(screen.queryByText('Sure?')).toBeNull()
    expect(focused()).toBe('Open')
    await press(ENTER)
    await flush(10)
    await press(ENTER)
    expect(run).toHaveBeenCalledOnce()
    expect(screen.queryByText('Sure?')).toBeNull()
  })
})
