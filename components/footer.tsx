'use client'

export function Footer() {
  const currentYear = new Date().getFullYear()

  return (
    <footer className="bg-d-card border-t border-d-line mt-12">
      <div className="max-w-[1400px] mx-auto px-4 md:px-6 py-10 flex flex-col items-center gap-5 text-center">
        <div className="flex flex-col items-center gap-2">
          <span className="font-mono text-[11px] uppercase tracking-[0.35em] text-d-mu">Powered by</span>
          <span className="flex items-center gap-3">
            <span className="h-px w-10 bg-d-line" />
            <span className="text-4xl md:text-5xl font-black tracking-[0.3em] text-d-tx pl-[0.3em]">NEEV</span>
            <span className="h-px w-10 bg-d-line" />
          </span>
        </div>
        <div className="text-xs text-d-mu">
          © {currentYear} Management Dashboard · by Manilal Patel. All rights reserved.
        </div>
      </div>
    </footer>
  )
}

export default Footer

// Neev brand footer
