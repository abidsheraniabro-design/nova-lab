import { useState } from 'react'
import { ArrowDownToLine, Database, LoaderCircle, Server } from 'lucide-react'

function makeId() {
  return crypto.randomUUID()
}

export function BackendGeneration({ project, prompt, selectedAgent, notify }: { project: NovaProject | null; prompt: string; selectedAgent: string; notify: (message: string) => void }) {
  const [busy, setBusy] = useState(false)
  const [writing, setWriting] = useState(false)
  const [preview, setPreview] = useState<NovaBackendPreview | null>(null)
  const [selectedPath, setSelectedPath] = useState('')
  const [resultNote, setResultNote] = useState('')

  const activeFile = preview?.files.find(file => file.path === selectedPath) || preview?.files[0] || null

  async function generateBackend() {
    if (!project || !selectedAgent || !prompt.trim()) return
    setBusy(true)
    setPreview(null)
    setResultNote('')
    try {
      const result = await window.nova.ai.send({
        projectId: project.id,
        agentId: selectedAgent,
        text: `Design a local SQLite-backed REST backend for these app requirements: ${prompt}\nReturn ONLY valid JSON with shape {"name":"App Backend","description":"...","entities":[{"name":"EntityName","fields":[{"name":"fieldName","type":"string|text|integer|number|boolean|datetime|date|json","required":true,"unique":false}]}]}. Return 1 to 6 entities with 2 to 12 fields each. Use simple English field names; do not include id, created_at, or updated_at fields. Do not return Markdown, file paths, dependencies, or claims that code was written or tested.`,
        requestId: makeId(),
      })
      if (!result.ok) throw new Error(result.message || 'The selected AI agent did not return a backend design.')
      const next = await window.nova.phase4.builder.backendPreview({ projectId: project.id, answer: result.text || '' })
      setPreview(next)
      setSelectedPath(next.files[0]?.path || '')
      notify(`Backend plan ready: ${next.spec.entities.length} entities, ${next.files.length} files. Review the generated files, then write them with approval.`)
    } catch (error) {
      notify(`Backend generation failed: ${String(error)}`)
    } finally {
      setBusy(false)
    }
  }

  async function writeBackend() {
    if (!project || !preview) return
    setWriting(true)
    try {
      const result = await window.nova.phase4.builder.backendExport({ projectId: project.id, spec: preview.spec })
      if (result.cancelled) {
        setResultNote('')
        notify('Cancelled — no backend files were written.')
        return
      }
      const written = result.written || []
      setResultNote(`Wrote ${written.length} files under backend/: ${written.map(path => path.replace(/^backend\//, '')).join(', ')}${result.backups?.length ? ` · ${result.backups.length} replaced file(s) backed up` : ''}`)
      notify(`Wrote ${written.length} backend files to the project.`)
    } catch (error) {
      notify(`Backend write failed: ${String(error)}`)
    } finally {
      setWriting(false)
    }
  }

  return <div className="p4-card backend-card">
    <div className="p4-panel-title"><Server size={15}/> PROMPT TO APP · BACKEND GENERATION</div>
    <p>Asks the selected agent for a data model based on the same prompt, then generates a dependency-free local Node.js + SQLite REST backend. Nothing is written until you review the files and approve the native confirmation dialog.</p>
    <button className="primary-btn p4-inline-action" disabled={busy || writing || !project || !selectedAgent || !prompt.trim()} onClick={() => void generateBackend()}>{busy ? <LoaderCircle className="spin" size={15}/> : <Database size={15}/>} Generate backend plan</button>
    {preview && <>
      <div className="backend-summary">
        <b>{preview.spec.name}</b>
        <small>{preview.spec.entities.length} entities · {preview.spec.entities.reduce((sum, entity) => sum + entity.fields.length, 0)} fields · {preview.files.length} files under backend/</small>
      </div>
      <div className="backend-file-tabs">{preview.files.map(file => <button key={file.path} className={file.path === activeFile?.path ? 'active' : ''} onClick={() => setSelectedPath(file.path)}>{file.path.replace(/^backend\//, '')}</button>)}</div>
      {activeFile && <div className="backend-preview">
        <div className="backend-preview-head"><b>{activeFile.path}</b><small>{activeFile.bytes} bytes</small></div>
        <pre className="phase4-console backend-code">{activeFile.content}</pre>
      </div>}
      <div className="inline-controls">
        <button className="primary-btn" disabled={writing || busy} onClick={() => void writeBackend()}>{writing ? <LoaderCircle className="spin" size={14}/> : <ArrowDownToLine size={14}/>} Write backend files…</button>
        <span className="p4-hint">Writes {preview.files.length} files under backend/ after approval; existing files are backed up.</span>
      </div>
    </>}
    {resultNote && <p className="p4-sign-result ok">{resultNote}</p>}
    {!preview && !busy && <small>The backend plan uses the prompt from the design card above. The generated API has no authentication and uses Node.js built-in SQLite (Node.js 22.13+).</small>}
  </div>
}
