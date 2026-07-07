import { useEffect, useState } from "react"
import { Circle } from "lucide-react"

const API_BASE = "http://localhost:8080"

export default function StatusBar() {
  const [health, setHealth] = useState(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let cancelled = false

    async function poll() {
      try {
        const res = await fetch(`${API_BASE}/api/health`)
        if (!res.ok) throw new Error("bad response")
        const data = await res.json()
        if (!cancelled) {
          setHealth(data)
          setError(false)
        }
      } catch {
        if (!cancelled) setError(true)
      }
    }

    poll()
    const interval = setInterval(poll, 5000)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [])

  const modelOk = health?.model_loaded && !error

  return (
    <div className="sticky top-0 z-50 bg-ink/95 backdrop-blur-md text-white border-b border-white/10">
      <div className="max-w-5xl mx-auto px-6 py-3 flex items-center justify-between font-mono text-xs">
        <div className="flex items-center gap-2">
          <span className="font-display font-semibold text-sm tracking-tight">
            Sovereign
          </span>
        </div>

        <div className="flex items-center gap-6 text-white/70">
          <div className="flex items-center gap-2">
            <Circle
              className={`size-2 ${
                error
                  ? "fill-red-500 text-red-500"
                  : modelOk
                  ? "fill-verified text-verified"
                  : "fill-yellow-500 text-yellow-500"
              }`}
            />
            <span>
              {error
                ? "backend unreachable"
                : health
                ? health.model_name
                : "checking..."}
            </span>
          </div>

          {health && !error && (
            <span>
              {health.document_count} document{health.document_count === 1 ? "" : "s"}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
