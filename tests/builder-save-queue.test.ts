import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBuilderSaveQueue, type BuilderSavePayload } from '../src/builder-save-queue'

const payload = (projectId: string): BuilderSavePayload => ({
  projectId,
  framework: 'react',
  activeScreenId: 'home',
  screens: [],
})

afterEach(() => vi.useRealTimers())

describe('builder debounced save queue', () => {
  it('debounces rapid edits and writes only the newest payload', async () => {
    vi.useFakeTimers()
    const save = vi.fn(async () => true)
    const queue = createBuilderSaveQueue(save, { delay: 250 })
    queue.schedule(payload('first'))
    await vi.advanceTimersByTimeAsync(100)
    queue.schedule(payload('second'))
    await vi.advanceTimersByTimeAsync(249)
    expect(save).not.toHaveBeenCalled()
    expect(queue.hasPending()).toBe(true)
    await vi.advanceTimersByTimeAsync(1)
    await queue.flush()
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][0].projectId).toBe('second')
    expect(queue.hasPending()).toBe(false)
  })

  it('flushes a pending edit immediately and cancels the stale timer', async () => {
    vi.useFakeTimers()
    const save = vi.fn(async () => true)
    const queue = createBuilderSaveQueue(save, { delay: 250 })
    queue.schedule(payload('pending'))
    await queue.flush()
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][0].projectId).toBe('pending')
    await vi.advanceTimersByTimeAsync(1000)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('replaces a pending payload with an explicit flush payload', async () => {
    vi.useFakeTimers()
    const save = vi.fn(async () => true)
    const queue = createBuilderSaveQueue(save, { delay: 250 })
    queue.schedule(payload('debounced'))
    await queue.flush(payload('immediate'))
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][0].projectId).toBe('immediate')
    await vi.advanceTimersByTimeAsync(1000)
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('serializes writes so a slow save cannot overtake a later flush', async () => {
    vi.useFakeTimers()
    let releaseFirst: () => void = () => {}
    const gate = new Promise<void>(resolve => { releaseFirst = resolve })
    const save = vi.fn(async (value: BuilderSavePayload) => {
      if (value.projectId === 'slow') await gate
      return true
    })
    const queue = createBuilderSaveQueue(save, { delay: 250 })
    queue.schedule(payload('slow'))
    await vi.advanceTimersByTimeAsync(250)
    expect(save).toHaveBeenCalledTimes(1)
    queue.schedule(payload('fast'))
    const flushed = queue.flush()
    await vi.advanceTimersByTimeAsync(250)
    expect(save).toHaveBeenCalledTimes(1)
    releaseFirst()
    await flushed
    expect(save.mock.calls.map(call => call[0].projectId)).toEqual(['slow', 'fast'])
  })

  it('reports save failures without blocking later writes', async () => {
    const onError = vi.fn()
    const save = vi.fn()
      .mockRejectedValueOnce(new Error('disk full'))
      .mockResolvedValueOnce(true)
    const queue = createBuilderSaveQueue(save, { onError })
    await queue.flush(payload('broken'))
    await queue.flush(payload('recovered'))
    expect(onError).toHaveBeenCalledTimes(1)
    expect(String(onError.mock.calls[0][0])).toContain('disk full')
    expect(save.mock.calls.map(call => call[0].projectId)).toEqual(['broken', 'recovered'])
  })

  it('drops pending edits on cancel', async () => {
    vi.useFakeTimers()
    const save = vi.fn(async () => true)
    const queue = createBuilderSaveQueue(save, { delay: 250 })
    queue.schedule(payload('discarded'))
    queue.cancel()
    expect(queue.hasPending()).toBe(false)
    await vi.advanceTimersByTimeAsync(1000)
    await queue.flush()
    expect(save).not.toHaveBeenCalled()
  })
})
