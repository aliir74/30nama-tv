import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { exitApp, is } from '../lib/tv'
import { StackContext, type Route, type Section } from './useStack'

// Screens below the top stay mounted (hidden) so focus and scroll survive a Back press.
export function StackProvider({ root, render }: { root: Route; render: (r: Route, active: boolean) => ReactNode }) {
  const [routes, setRoutes] = useState<Route[]>([root])

  const push = useCallback((r: Route) => setRoutes((s) => [...s, r]), [])
  const replace = useCallback((r: Route) => setRoutes((s) => [...s.slice(0, -1), r]), [])
  const back = useCallback(() => setRoutes((s) => (s.length > 1 ? s.slice(0, -1) : s)), [])
  const navigate = useCallback((s: Section) => setRoutes(s === 'home' ? [root] : [root, { name: s }]), [root])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!is(e, 'Back')) return
      // Text inputs need Backspace for editing.
      if (e.keyCode === 8 && e.target instanceof HTMLInputElement) return
      e.preventDefault()
      setRoutes((s) => {
        if (s.length > 1) return s.slice(0, -1)
        exitApp()
        return s
      })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const top = routes[routes.length - 1]
  const value = useMemo(() => ({ route: top, depth: routes.length, push, replace, back, navigate }), [top, routes.length, push, replace, back, navigate])

  return (
    <StackContext.Provider value={value}>
      {routes.map((r, i) => (
        <div key={i} className="screen" hidden={i !== routes.length - 1}>
          {render(r, i === routes.length - 1)}
        </div>
      ))}
    </StackContext.Provider>
  )
}
