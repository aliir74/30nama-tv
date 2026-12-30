import { api } from './endpoints'

export const streamQuery = (id: number) => ({ queryKey: ['stream', id], queryFn: () => api.stream(id), staleTime: 10 * 60_000 })
