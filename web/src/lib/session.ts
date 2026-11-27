import { useQuery, useQueryClient } from '@tanstack/react-query'

import { api, ApiError, type Admin, type Me } from './api'

// Who is signed in. An organisation's user and an administrator of the
// directory have separate sessions; a page asks for the one it needs.

export const ME = ['me'] as const
export const ADMIN = ['admin', 'me'] as const

/** null when nobody is signed in. */
async function orNull<T>(load: () => Promise<T>): Promise<T | null> {
  try {
    return await load()
  } catch (err) {
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) return null
    throw err
  }
}

export function useMe() {
  return useQuery<Me | null>({ queryKey: ME, queryFn: () => orNull(api.me), staleTime: 60_000, retry: false })
}

export function useAdmin() {
  return useQuery<Admin | null>({ queryKey: ADMIN, queryFn: async () => (await orNull(api.adminMe))?.admin ?? null, staleTime: 60_000, retry: false })
}

/** Leaves, and forgets everything that was loaded for the person who leaves. */
export function useSignOut(kind: 'user' | 'admin' = 'user') {
  const qc = useQueryClient()
  return async () => {
    await (kind === 'user' ? api.signOut() : api.adminSignOut()).catch(() => undefined)
    qc.clear()
  }
}
