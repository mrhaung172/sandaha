import { useEffect, useState } from 'react'
import { ws } from '../api/ws'

export function useSeconds(deadline: number) {
  const remaining = () => Math.max(0, Math.ceil((deadline - ws.serverOffset - Date.now()) / 1000))
  const [seconds, setSeconds] = useState(remaining)
  useEffect(() => {
    if (!deadline) return
    setSeconds(remaining())
    const id = setInterval(() => {
      const left = remaining()
      setSeconds(left)
      if (!left) clearInterval(id)
    }, 200)
    return () => clearInterval(id)
  }, [deadline])
  return seconds
}
