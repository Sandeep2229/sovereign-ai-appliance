import { useState, useRef } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { ArrowRight, FileText, CircleX, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import MeshBackground from "@/components/ui/mesh-background"

const API_BASE = "http://localhost:8080"

export default function Ask() {
  const [question, setQuestion] = useState("")
  const [answer, setAnswer] = useState("")
  const [citations, setCitations] = useState([])
  const [answerable, setAnswerable] = useState(null)
  const [loading, setLoading] = useState(false)
  const [asked, setAsked] = useState(false)
  const startTimeRef = useRef(null)
  const [elapsed, setElapsed] = useState(0)

  async function handleAsk(e) {
    e.preventDefault()
    if (!question.trim() || loading) return

    setLoading(true)
    setAsked(true)
    setAnswer("")
    setCitations([])
    setAnswerable(null)
    startTimeRef.current = Date.now()

    const timer = setInterval(() => {
      setElapsed(((Date.now() - startTimeRef.current) / 1000).toFixed(1))
    }, 100)

    try {
      const res = await fetch(`${API_BASE}/api/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      })

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ""

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })

        const lines = buffer.split("\n\n")
        buffer = lines.pop()

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue
          const event = JSON.parse(line.slice(6))

          if (event.type === "token") {
            setAnswer((prev) => prev + event.content)
          } else if (event.type === "final") {
            setAnswer(event.answer)
            setCitations(event.citations)
            setAnswerable(event.answerable)
          }
        }
      }
    } catch {
      setAnswer("Something went wrong reaching the appliance.")
      setAnswerable(false)
    } finally {
      clearInterval(timer)
      setLoading(false)
    }
  }

  return (
    <div className="relative min-h-[calc(100vh-64px)] text-white overflow-hidden">
      <MeshBackground />
      <div className="relative z-10 max-w-3xl mx-auto px-6 pt-20 pb-32">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="text-center mb-10"
        >
          <h1 className="font-display text-4xl md:text-5xl font-semibold leading-tight mb-4">
            Ask your <span className="text-cobalt">documents.</span>
          </h1>
          <p className="text-white/50 text-sm max-w-md mx-auto">
            Every answer is grounded in what you've uploaded. Nothing else, nothing invented.
          </p>
        </motion.div>

        <motion.form
          onSubmit={handleAsk}
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.15, ease: "easeOut" }}
          className="relative mb-4"
        >
          <div className="flex items-center gap-2 bg-white rounded-2xl px-4 py-2 shadow-lg">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="What does the policy say about data retention?"
              className="flex-1 bg-transparent text-ink placeholder-ink/35 outline-none text-base py-3 font-body min-w-0"
            />

            <Button type="submit" disabled={loading || !question.trim()} size="lg">
              {loading ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <>
                  Ask <ArrowRight className="size-4" />
                </>
              )}
            </Button>
          </div>
        </motion.form>

        {loading && (
          <p className="text-center text-white/30 text-xs font-mono mb-8">
            {elapsed}s elapsed
          </p>
        )}

        <AnimatePresence>
          {asked && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4 }}
              className="mt-12 space-y-8"
            >
              {answerable === false ? (
                <motion.div
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="rounded-2xl border border-yellow-500/30 bg-yellow-500/5 px-6 py-5 flex items-start gap-3"
                >
                  <CircleX className="size-5 text-yellow-500 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-medium text-yellow-500 text-sm mb-1">
                      Not answerable from your documents
                    </p>
                    <p className="text-white/60 text-sm">{answer}</p>
                  </div>
                </motion.div>
              ) : (
                <div className="rounded-2xl bg-white/5 border border-white/10 px-6 py-6">
                  <p className="text-white/90 leading-relaxed whitespace-pre-wrap">
                    {answer}
                    {loading && (
                      <span className="inline-block w-2 h-4 bg-cobalt/80 ml-0.5 animate-pulse" />
                    )}
                  </p>
                </div>
              )}

              {citations.length > 0 && (
                <div className="space-y-3">
                  <p className="text-xs uppercase tracking-wide text-white/40 font-mono">
                    Grounded in
                  </p>
                  {citations.map((c, i) => (
                    <motion.div
                      key={i}
                      initial={{ opacity: 0, y: 16 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.4, delay: i * 0.1 }}
                      className="rounded-xl border border-verified/20 bg-verified/5 px-5 py-4 flex gap-3"
                    >
                      <FileText className="size-4 text-verified shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-verified mb-1">{c.document}</p>
                        <p className="font-mono text-xs text-white/60 leading-relaxed">
                          {c.excerpt}
                        </p>
                      </div>
                    </motion.div>
                  ))}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}
