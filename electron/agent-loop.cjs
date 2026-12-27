const TOOL_NAMES = Object.freeze([
  'run_command',
  'write_file',
  'delete_path',
  'make_directory',
  'read_file',
  'list_files',
  'screenshot',
  'git_snapshot',
])

const TOOL_PROTOCOL = `You are operating as a full-control coding agent inside a local NOVA LAB project workspace.
Available tools:
- run_command { "command": string } - run a terminal command in the project root.
- write_file { "path": string, "content": string } - create or overwrite a file inside the project.
- delete_path { "path": string } - delete a file or directory inside the project.
- make_directory { "path": string } - create a directory inside the project.
- read_file { "path": string } - read a project file.
- list_files { "path"?: string } - list project files.
- screenshot { "path"?: string } - capture the current screen to a workspace PNG file.
- git_snapshot {} - create a pre-task git snapshot when configured.

To call a tool, respond with ONLY one JSON object, for example:
{"plan":["Inspect the files","Create the page"],"tool":{"name":"list_files","arguments":{}}}
or {"type":"tool","name":"run_command","arguments":{"command":"mkdir -p src"}}
After each tool result you will be asked for the next step. When finished, respond with either {"type":"final","content":"your final answer"} or normal final text (not JSON).
Never invent tool results. Paths must stay inside the project workspace. Protected system and credential locations are always blocked, even in Allow All mode.`

function buildAgentSystemPrompt(mode = 'ask') {
  const permissionText = mode === 'allow_all'
    ? 'Permission mode: ALLOW ALL. Commands, file edits, deletes and directory operations run without approval, but protected paths remain blocked.'
    : 'Permission mode: ASK FIRST. Each command, file edit, delete or directory operation shows an inline approval card with Allow, Deny and Allow All from now.'
  return `${TOOL_PROTOCOL}\n${permissionText}`
}

function stripCodeFence(value) {
  const text = String(value || '').trim()
  const fenced = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  return fenced ? fenced[1].trim() : text
}

function tryParseJson(text) {
  try { return JSON.parse(text) } catch { return undefined }
}

function scanJsonObject(text) {
  const source = String(text || '')
  for (let start = 0; start < source.length; start++) {
    if (source[start] !== '{') continue
    let depth = 0
    let inString = false
    let escaped = false
    for (let index = start; index < source.length; index++) {
      const character = source[index]
      if (inString) {
        if (escaped) escaped = false
        else if (character === '\\') escaped = true
        else if (character === '"') inString = false
        continue
      }
      if (character === '"') inString = true
      else if (character === '{') depth += 1
      else if (character === '}') {
        depth -= 1
        if (depth === 0) {
          const parsed = tryParseJson(source.slice(start, index + 1))
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
          break
        }
      }
    }
  }
  return null
}

function normalizeToolCall(object) {
  if (!object || typeof object !== 'object' || Array.isArray(object)) return null
  let name = null
  let args = {}
  let plan = Array.isArray(object.plan) ? object.plan.map(item => String(item)).slice(0, 20) : null
  const candidate = object.tool || object.tool_call || object.action
  if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
    name = candidate.name || candidate.tool || null
    args = candidate.arguments ?? candidate.args ?? candidate.input ?? {}
  } else if (typeof candidate === 'string') {
    name = candidate
    args = object.arguments ?? object.args ?? object.input ?? {}
  } else if (object.type === 'tool') {
    name = object.name || object.tool || null
    args = object.arguments ?? object.args ?? object.input ?? {}
  } else if (Array.isArray(object.tool_calls) && object.tool_calls[0]) {
    const first = object.tool_calls[0]
    name = first.function?.name || first.name || null
    const rawArgs = first.function?.arguments ?? first.arguments ?? first.args ?? {}
    if (typeof rawArgs === 'string') {
      const parsed = tryParseJson(rawArgs)
      args = parsed && typeof parsed === 'object' ? parsed : {}
    } else args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {}
  }
  if (typeof name !== 'string' || !name.trim()) return null
  if (typeof args === 'string') {
    const parsed = tryParseJson(args)
    args = parsed && typeof parsed === 'object' ? parsed : {}
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) args = {}
  return { name: name.trim(), arguments: args, plan }
}

function parseAgentResponse(text) {
  const raw = String(text ?? '')
  const trimmed = raw.trim()
  if (!trimmed) return { type: 'final', content: '' }
  const whole = tryParseJson(stripCodeFence(trimmed))
  if (whole && typeof whole === 'object' && !Array.isArray(whole)) {
    if (whole.type === 'final') return { type: 'final', content: String(whole.content ?? whole.text ?? whole.message ?? '') }
    const call = normalizeToolCall(whole)
    if (call) return { type: 'tool', ...call, raw: trimmed }
    if (whole.tool || whole.tool_calls || whole.tool_call) return { type: 'final', content: trimmed }
  }
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced) {
    const parsed = tryParseJson(fenced[1].trim())
    if (parsed && typeof parsed === 'object') {
      if (parsed.type === 'final') return { type: 'final', content: String(parsed.content ?? parsed.text ?? '') }
      const call = normalizeToolCall(parsed)
      if (call) return { type: 'tool', ...call, raw: trimmed }
    }
  }
  // A lone JSON fallback inside otherwise short text is only treated as a tool
  // call when it explicitly looks like one; plain prose stays plain text.
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    const scanned = scanJsonObject(trimmed)
    if (scanned) {
      const call = normalizeToolCall(scanned)
      if (call) return { type: 'tool', ...call, raw: trimmed }
    }
  }
  return { type: 'final', content: raw }
}

function abortError(code, message) {
  return Object.assign(new Error(message), { code })
}

class AgentLoop {
  constructor({
    invoke,
    tools,
    maxIterations = 12,
    timeoutMs = 300000,
    onEvent = () => {},
    now = () => Date.now(),
  } = {}) {
    if (typeof invoke !== 'function') throw new Error('AgentLoop requires an invoke function.')
    if (!tools || typeof tools.execute !== 'function') throw new Error('AgentLoop requires a tool executor.')
    this.invoke = invoke
    this.tools = tools
    this.maxIterations = Math.max(1, Math.min(40, Number(maxIterations) || 12))
    this.timeoutMs = Math.max(1000, Number(timeoutMs) || 300000)
    this.onEvent = onEvent
    this.now = now
  }

  emit(event) {
    try { this.onEvent(event) } catch { /* listener failures are best effort */ }
  }

  async run({
    messages,
    mode = 'ask',
    projectId = null,
    conversationId = null,
    taskId = null,
    signal,
    context = {},
    onChunk,
  } = {}) {
    const controller = new AbortController()
    let currentMode = mode === 'allow_all' ? 'allow_all' : 'ask'
    let timedOut = false
    const startedAt = this.now()
    const steps = []
    let partialOutput = ''
    let streamedThisTurn = ''
    let externalAbort = null
    if (signal) {
      externalAbort = () => controller.abort(signal.reason || abortError('TASK_CANCELLED', 'Task cancelled by user.'))
      if (signal.aborted) externalAbort()
      else signal.addEventListener('abort', externalAbort, { once: true })
    }
    const timer = setTimeout(() => {
      timedOut = true
      controller.abort(abortError('TASK_TIMEOUT', 'Task timed out.'))
    }, this.timeoutMs)
    timer.unref?.()

    const conversation = Array.isArray(messages) ? messages.map(message => ({ role: String(message.role || 'user'), content: String(message.content ?? '') })) : []
    const toolCtx = {
      projectId,
      conversationId,
      taskId,
      mode: currentMode,
      signal: controller.signal,
      onOutput: (chunk, stream) => this.emit({ type: 'tool-output', taskId, conversationId, tool: 'run_command', stream, chunk: String(chunk).slice(0, 8000) }),
      ...context,
    }
    const setMode = async next => {
      currentMode = next === 'allow_all' ? 'allow_all' : 'ask'
      toolCtx.mode = currentMode
      try { await context.setPermissionMode?.(currentMode) } catch { /* best effort */ }
      this.emit({ type: 'permission-mode', taskId, conversationId, mode: currentMode })
    }
    toolCtx.setPermissionMode = setMode
    const cancelledResult = (message = 'Cancelled by user.') => ({
      ok: false,
      status: 'cancelled',
      message,
      partialOutput: partialOutput || streamedThisTurn,
      mode: currentMode,
      steps,
      iterations: steps.length,
      durationMs: this.now() - startedAt,
    })

    try {
      for (let iteration = 0; iteration < this.maxIterations; iteration++) {
        if (controller.signal.aborted) return timedOut ? { ...cancelledResult('Task timed out.'), status: 'timeout', message: 'Task timed out.' } : cancelledResult()
        streamedThisTurn = ''
        let turn
        try {
          turn = await this.invoke(conversation, {
            signal: controller.signal,
            onChunk: chunk => {
              const text = String(chunk ?? '')
              if (!text) return
              streamedThisTurn += text
              partialOutput = streamedThisTurn
              try { onChunk?.(text) } catch { /* best effort */ }
              this.emit({ type: 'delta', taskId, conversationId, chunk: text })
            },
          })
        } catch (error) {
          if (controller.signal.aborted) {
            return timedOut ? { ...cancelledResult('Task timed out.'), status: 'timeout', message: 'Task timed out.' } : cancelledResult()
          }
          turn = { status: 'error', message: String(error?.message || error).slice(0, 1000) }
        }
        if (controller.signal.aborted || turn?.status === 'cancelled') {
          return timedOut ? { ...cancelledResult('Task timed out.'), status: 'timeout', message: 'Task timed out.' } : cancelledResult()
        }
        if (!turn || turn.status !== 'completed') {
          return {
            ok: false,
            status: turn?.status || 'error',
            message: String(turn?.message || 'The model request failed.').slice(0, 1000),
            partialOutput: partialOutput || streamedThisTurn,
            mode: currentMode,
            steps,
            iterations: steps.length,
            durationMs: this.now() - startedAt,
          }
        }
        const text = String(turn.text ?? '')
        // Prefer streamed output when a provider streamed the same final text;
        // non-streaming providers still return the complete text here.
        if (!streamedThisTurn.trim() || !text.includes(streamedThisTurn.trim())) partialOutput = text
        else partialOutput = streamedThisTurn
        const parsed = parseAgentResponse(text)
        if (parsed.type !== 'tool') {
          const content = parsed.type === 'final' ? parsed.content : text
          partialOutput = content
          conversation.push({ role: 'assistant', content })
          this.emit({ type: 'final', taskId, conversationId, content })
          return {
            ok: true,
            status: 'completed',
            text: content,
            mode: currentMode,
            iterations: iteration + 1,
            steps,
            partialOutput: content,
            durationMs: this.now() - startedAt,
          }
        }
        if (!TOOL_NAMES.includes(parsed.name)) {
          const errorResult = { ok: false, error: `Unknown tool "${parsed.name}". Available tools: ${TOOL_NAMES.join(', ')}.` }
          conversation.push({ role: 'assistant', content: parsed.raw || text })
          conversation.push({ role: 'user', content: `Tool result for ${parsed.name}:\n${JSON.stringify(errorResult)}` })
          steps.push({ iteration: iteration + 1, tool: parsed.name, arguments: parsed.arguments, ok: false, error: errorResult.error })
          this.emit({ type: 'tool-result', taskId, conversationId, tool: parsed.name, result: errorResult })
          continue
        }
        if (parsed.plan?.length) this.emit({ type: 'plan', taskId, conversationId, plan: parsed.plan })
        this.emit({ type: 'tool-start', taskId, conversationId, tool: parsed.name, arguments: parsed.arguments })
        conversation.push({ role: 'assistant', content: parsed.raw || JSON.stringify({ plan: parsed.plan || [], tool: { name: parsed.name, arguments: parsed.arguments } }) })
        let result
        try {
          result = await this.tools.execute(parsed.name, parsed.arguments, toolCtx)
        } catch (error) {
          if (error?.code === 'APPROVAL_CANCELLED' || controller.signal.aborted) {
            return timedOut ? { ...cancelledResult('Task timed out.'), status: 'timeout', message: 'Task timed out.' } : cancelledResult()
          }
          result = { ok: false, error: String(error?.message || error).slice(0, 2000), code: error?.code || 'TOOL_ERROR' }
        }
        const step = {
          iteration: iteration + 1,
          tool: parsed.name,
          arguments: parsed.arguments,
          ok: Boolean(result?.ok),
          result,
        }
        steps.push(step)
        this.emit({ type: 'tool-result', taskId, conversationId, tool: parsed.name, result })
        const serialized = JSON.stringify(result ?? null)
        conversation.push({
          role: 'user',
          content: `Tool result for ${parsed.name}:\n${serialized.length > 12000 ? `${serialized.slice(0, 12000)}…` : serialized}`,
        })
      }
      return {
        ok: false,
        status: 'max_iterations',
        message: `Stopped after ${this.maxIterations} tool iterations without a final answer.`,
        partialOutput: partialOutput || streamedThisTurn,
        mode: currentMode,
        steps,
        iterations: steps.length,
        durationMs: this.now() - startedAt,
      }
    } finally {
      clearTimeout(timer)
      if (signal && externalAbort) signal.removeEventListener('abort', externalAbort)
    }
  }
}

module.exports = { AgentLoop, TOOL_NAMES, TOOL_PROTOCOL, buildAgentSystemPrompt, parseAgentResponse }
