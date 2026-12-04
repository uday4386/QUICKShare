export function Header() {
  return (
    <header className="border-b border-gray-300 bg-white">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-3">
        <div>
          <h1 className="text-xl font-bold text-blue-800 sm:text-2xl">Quick Share</h1>
          <p className="text-sm text-gray-600">
            Share text &amp; files with a 6-digit code · No login
          </p>
        </div>
        <div className="hidden text-right text-xs text-gray-500 sm:block">
          <div>Valid for 24 hours</div>
          <div>Max 1 GB / share</div>
        </div>
      </div>
    </header>
  )
}
