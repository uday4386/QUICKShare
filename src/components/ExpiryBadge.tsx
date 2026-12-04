import { useEffect, useState } from 'react'
import { Clock } from 'lucide-react'
import { formatRemaining } from '../lib/format'

export function ExpiryBadge({ expiresAt }: { expiresAt: string }) {
  const [label, setLabel] = useState(() => formatRemaining(expiresAt))

  useEffect(() => {
    const tick = () => setLabel(formatRemaining(expiresAt))
    tick()
    const id = window.setInterval(tick, 30_000)
    return () => window.clearInterval(id)
  }, [expiresAt])

  const expired = label === 'Expired'

  return (
    <span
      className={
        expired
          ? 'inline-flex items-center gap-1.5 rounded border border-red-300 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700'
          : 'inline-flex items-center gap-1.5 rounded border border-gray-300 bg-white px-2.5 py-1 text-xs font-semibold text-gray-700'
      }
    >
      <Clock className="h-3.5 w-3.5" />
      {label}
    </span>
  )
}
