import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { ExpiryBadge } from './ExpiryBadge'

export function CodeDisplay({
  code,
  expiresAt,
}: {
  code: string
  expiresAt: string
}) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    await navigator.clipboard.writeText(code)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1600)
  }

  return (
    <div className="rounded border border-blue-300 bg-blue-50 p-4 text-center">
      <p className="text-sm font-medium text-gray-700">Your share code</p>
      <p className="mt-2 text-4xl font-bold tracking-[0.3em] text-blue-900 sm:text-5xl">
        {code}
      </p>
      <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
        <ExpiryBadge expiresAt={expiresAt} />
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-2 rounded border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-800 hover:bg-gray-50"
        >
          {copied ? <Check className="h-4 w-4 text-green-700" /> : <Copy className="h-4 w-4" />}
          {copied ? 'Copied' : 'Copy Code'}
        </button>
      </div>
      <p className="mt-2 text-xs text-gray-600">
        Open another device → enter this code → get content. Expires in 24 hours.
      </p>
    </div>
  )
}
