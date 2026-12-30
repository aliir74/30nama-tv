import { createContext, useContext } from 'react'

// Where a title list comes from; one ListScreen renders all of them.
export type ListSource =
  | { kind: 'archive'; slug: string }
  | { kind: 'filter'; params: Record<string, unknown> }
  // `imdb` (nm…) matches exactly; a name alone matches any credit containing one of its words.
  | { kind: 'person'; role: 'actor' | 'director'; name: string; imdb?: string }

export type Route =
  | { name: 'home' }
  | { name: 'search' }
  | { name: 'browse' }
  | { name: 'filters' }
  | { name: 'mylist' }
  | { name: 'notifications' }
  | { name: 'profile' }
  | { name: 'list'; title: string; source: ListSource }
  | { name: 'title'; id: number }
  | { name: 'player'; id: number; fileId?: number }

// Destinations of the side menu. Each one sits directly on top of home.
export type Section = 'home' | 'search' | 'browse' | 'mylist' | 'notifications' | 'profile'

export type Stack = {
  route: Route
  depth: number
  push: (r: Route) => void
  replace: (r: Route) => void
  back: () => void
  // Jump to a side-menu section, dropping anything stacked above home.
  navigate: (s: Section) => void
}

export const StackContext = createContext<Stack | null>(null)

export function useStack(): Stack {
  const s = useContext(StackContext)
  if (!s) throw new Error('useStack outside StackProvider')
  return s
}
