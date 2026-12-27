const fsp = require('node:fs/promises')
const path = require('node:path')

function timestampName(date = new Date()) {
  return `screenshot-${date.toISOString().replace(/[:.]/g, '-')}.png`
}

function electronDesktopCapture({ desktopCapturer, screen }) {
  return async function capture() {
    if (!desktopCapturer || typeof desktopCapturer.getSources !== 'function') throw new Error('Desktop capture is unavailable in this build.')
    const display = typeof screen?.getPrimaryDisplay === 'function' ? screen.getPrimaryDisplay() : null
    const width = Math.max(1, Number(display?.size?.width) || 1920)
    const height = Math.max(1, Number(display?.size?.height) || 1080)
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: Math.min(width * 2, 4096), height: Math.min(height * 2, 4096) },
      fetchWindowIcons: false,
    })
    const source = (display?.id !== undefined && sources.find(item => String(item.display_id) === String(display.id))) || sources[0]
    if (!source) throw new Error('No screen was available for capture.')
    if (!source.thumbnail || (typeof source.thumbnail.isEmpty === 'function' && source.thumbnail.isEmpty())) {
      throw new Error('The screen capture returned an empty image. Check screen-recording permission.')
    }
    return { buffer: source.thumbnail.toPNG(), width, height, sourceName: source.name || 'Screen' }
  }
}

async function takeScreenshot({ projectRoot, capture, outputDir = '.nova/screenshots', fileName, now = () => new Date() }) {
  if (!projectRoot || typeof projectRoot !== 'string') throw new Error('A workspace root is required for screenshots.')
  if (typeof capture !== 'function') throw new Error('A screen capture implementation is required.')
  const root = path.resolve(projectRoot)
  const directory = path.resolve(root, outputDir)
  const relativeDirectory = path.relative(root, directory)
  if (!relativeDirectory || relativeDirectory.startsWith('..') || path.isAbsolute(relativeDirectory)) {
    throw new Error('Screenshots must be stored inside the workspace.')
  }
  const name = fileName && /^[\w.-]{1,120}\.png$/i.test(fileName) ? fileName : timestampName(now())
  const result = await capture()
  const buffer = Buffer.isBuffer(result) ? result : Buffer.from(result?.buffer || [])
  if (!buffer.length) throw new Error('The screenshot capture was empty.')
  await fsp.mkdir(directory, { recursive: true })
  const target = path.join(directory, name)
  await fsp.writeFile(target, buffer)
  return {
    path: path.relative(root, target).replaceAll(path.sep, '/'),
    absolutePath: target,
    bytes: buffer.length,
    width: Number(result?.width) || null,
    height: Number(result?.height) || null,
    capturedAt: now().toISOString(),
  }
}

module.exports = { electronDesktopCapture, takeScreenshot, timestampName }
