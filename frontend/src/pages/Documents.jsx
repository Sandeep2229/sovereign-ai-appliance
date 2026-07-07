import { useEffect, useState, useCallback } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { Upload, FileText, Trash2, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import MeshBackground from "@/components/ui/mesh-background"

const API_BASE = "http://localhost:8080"

export default function Documents() {
  const [documents, setDocuments] = useState([])
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState(null)
  const [dragOver, setDragOver] = useState(false)

  const loadDocuments = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/documents`)
      const data = await res.json()
      setDocuments(data.documents)
    } catch {
      setError("Could not reach the backend.")
    }
  }, [])

  useEffect(() => {
    loadDocuments()
  }, [loadDocuments])

  async function handleFiles(files) {
    if (!files || files.length === 0) return
    setUploading(true)
    setError(null)

    for (const file of files) {
      const formData = new FormData()
      formData.append("file", file)
      try {
        const res = await fetch(`${API_BASE}/api/documents`, {
          method: "POST",
          body: formData,
        })
        if (!res.ok) {
          const data = await res.json()
          throw new Error(data.detail || "Upload failed")
        }
      } catch (err) {
        setError(err.message)
      }
    }

    setUploading(false)
    loadDocuments()
  }

  async function handleDelete(id) {
    try {
      await fetch(`${API_BASE}/api/documents/${id}`, { method: "DELETE" })
      loadDocuments()
    } catch {
      setError("Could not delete document.")
    }
  }

  function formatSize(bytes) {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  return (
    <div className="relative min-h-[calc(100vh-64px)] overflow-hidden">
      <MeshBackground />
      <div className="relative z-10 max-w-5xl mx-auto px-6 py-10">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
        >
          <h1 className="font-display text-3xl font-semibold mb-1 text-white">Documents</h1>
          <p className="text-white/50 text-sm mb-8">
            Upload PDFs or text files. Everything stays on this machine.
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.1 }}
          onDragOver={(e) => {
            e.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragOver(false)
            handleFiles(e.dataTransfer.files)
          }}
          animate={
            dragOver
              ? { scale: 1.02, opacity: 1, y: 0 }
              : { scale: 1, opacity: 1, y: 0 }
          }
          className={`rounded-card border-2 border-dashed p-12 text-center bg-white/15 backdrop-blur-2xl backdrop-saturate-150 shadow-[0_20px_60px_-12px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.4)] transition-colors ${
            dragOver ? "border-cobalt/70 bg-white/25" : "border-white/25"
          }`}
        >
          {uploading ? (
            <div className="flex flex-col items-center gap-3 text-white/80">
              <Loader2 className="size-6 animate-spin" />
              <p className="text-sm">Uploading and indexing...</p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3">
              <motion.div
                animate={dragOver ? { y: -4 } : { y: 0 }}
                transition={{ type: "spring", stiffness: 300 }}
              >
                <Upload className="size-6 text-white/70" />
              </motion.div>
              <p className="text-sm text-white/90">Drag a file here, or</p>
              <label>
                <input
                  type="file"
                  accept=".pdf,.txt"
                  multiple
                  className="hidden"
                  onChange={(e) => handleFiles(e.target.files)}
                />
                <Button asChild size="sm" variant="outline">
                  <span>Choose file</span>
                </Button>
              </label>
            </div>
          )}
        </motion.div>

        {error && (
          <p className="mt-4 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
            {error}
          </p>
        )}

        <div className="mt-10">
          {documents.length === 0 ? (
            <p className="text-sm text-white/40">No documents uploaded yet.</p>
          ) : (
            <div className="space-y-2">
              <AnimatePresence>
                {documents.map((doc, i) => (
                  <motion.div
                    key={doc.id}
                    initial={{ opacity: 0, y: 16, rotateX: -6 }}
                    animate={{ opacity: 1, y: 0, rotateX: 0 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    transition={{ duration: 0.35, delay: i * 0.08 }}
                    whileHover={{ scale: 1.015, rotateX: 2, y: -2 }}
                    style={{ transformPerspective: 800 }}
                    className="flex items-center justify-between rounded-xl border border-white/25 bg-white/15 backdrop-blur-2xl backdrop-saturate-150 shadow-[0_8px_24px_-8px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.3)] px-4 py-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <FileText className="size-4 text-white/60 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate text-white">{doc.name}</p>
                        <p className="font-mono text-xs text-white/60">
                          {formatSize(doc.size_bytes)} · {doc.chunk_count} chunk
                          {doc.chunk_count === 1 ? "" : "s"} ·{" "}
                          {new Date(doc.uploaded_at).toLocaleString()}
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleDelete(doc.id)}
                      aria-label={`Delete ${doc.name}`}
                    >
                      <Trash2 className="size-4 text-red-500" />
                    </Button>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
