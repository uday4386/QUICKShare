import { Header } from './components/Header'
import { ReceivePanel } from './components/ReceivePanel'
import { SendPanel } from './components/SendPanel'
import { isConfigured } from './lib/supabase'
import { Alert } from './components/Alert'

export default function App() {
  return (
    <div className="min-h-screen bg-gray-100">
      <Header />

      <main className="mx-auto w-full max-w-[1500px] px-4 py-5 pb-12">
        {!isConfigured ? (
          <div className="mb-4">
            <Alert
              tone="info"
              message="Connect Supabase: copy .env.example to .env, set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, then run SQL migration + deploy Edge Functions (see README)."
            />
          </div>
        ) : null}

        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_400px]">
          <SendPanel />
          <ReceivePanel />
        </div>

        <footer className="mt-6 text-center text-sm text-gray-600">
          No signup · No login · Content expires after 24 hours · Suitable for large SAP text payloads
        </footer>
      </main>
    </div>
  )
}
