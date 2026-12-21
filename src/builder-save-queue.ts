export type BuilderSavePayload = {
  projectId: string
  framework: string
  activeScreenId: string | null
  screens: NovaBuilderScreen[]
  breakpoints?: NovaBuilderBreakpoint[]
}

export interface BuilderSaveQueue {
  schedule: (payload: BuilderSavePayload) => void
  flush: (payload?: BuilderSavePayload) => Promise<void>
  cancel: () => void
  hasPending: () => boolean
}

type SaveFunction = (payload: BuilderSavePayload) => Promise<unknown>

export function createBuilderSaveQueue(
  save: SaveFunction,
  { delay = 250, onError }: { delay?: number; onError?: (error: unknown) => void } = {},
): BuilderSaveQueue {
  let timer: ReturnType<typeof setTimeout> | null = null
  let pending: BuilderSavePayload | null = null
  let chain: Promise<void> = Promise.resolve()

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  const write = (): Promise<void> => {
    const payload = pending
    pending = null
    if (!payload) return chain
    chain = chain.then(async () => {
      try {
        await save(payload)
      } catch (error) {
        onError?.(error)
      }
    })
    return chain
  }

  const schedule = (payload: BuilderSavePayload) => {
    pending = payload
    clearTimer()
    timer = setTimeout(() => {
      timer = null
      void write()
    }, delay)
  }

  const flush = (payload?: BuilderSavePayload): Promise<void> => {
    if (payload) pending = payload
    clearTimer()
    return write()
  }

  const cancel = () => {
    clearTimer()
    pending = null
  }

  return { schedule, flush, cancel, hasPending: () => pending !== null }
}
