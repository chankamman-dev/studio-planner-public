import { useCallback, createContext, useContext, useState, useEffect } from 'react'
export const Profile = createContext('local')
export function usePreference<T>(key: string, initial: T) {
  const profile = useContext(Profile)
  const id = 'studio.' + profile + '.' + key
  const [value, set] = useState<T>(() => {
    try {
      const stored = localStorage.getItem(id)
      if (stored !== null) return JSON.parse(stored) as T
    } catch {}
    return initial
  })
  const persist = useCallback(
    (next: T) => {
      try {
        localStorage.setItem(id, JSON.stringify(next))
      } catch {}
    },
    [id]
  )
  useEffect(() => persist(value), [persist, value])
  return [value, set, persist] as const
}
