import clsx from 'clsx'
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'

type Tone = 'error' | 'success' | 'info'

const styles: Record<Tone, string> = {
  error: 'border-red-300 bg-red-50 text-red-800',
  success: 'border-green-300 bg-green-50 text-green-800',
  info: 'border-blue-300 bg-blue-50 text-blue-800',
}

const icons: Record<Tone, typeof AlertCircle> = {
  error: AlertCircle,
  success: CheckCircle2,
  info: Info,
}

export function Alert({
  tone,
  message,
  onClose,
}: {
  tone: Tone
  message: string
  onClose?: () => void
}) {
  const Icon = icons[tone]
  return (
    <div
      role="status"
      className={clsx(
        'flex items-start gap-3 rounded border px-3 py-2.5 text-sm',
        styles[tone],
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <p className="flex-1 leading-relaxed">{message}</p>
      {onClose ? (
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 opacity-70 hover:opacity-100"
          aria-label="Dismiss"
        >
          <X className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  )
}
