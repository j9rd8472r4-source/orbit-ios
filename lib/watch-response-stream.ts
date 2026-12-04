// get_watch streams a JSON array: the small player response arrives before the
// much larger watch-next response. Release each complete entry without waiting
// for the rest of the array, but never release unfiltered player data.
export function transformWatchResponseStream(
  body: ReadableStream<Uint8Array>,
  transform: (text: string) => string,
): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  let buffer = ''
  let scan = 0
  let depth = 0
  let inString = false
  let escaped = false
  let entryStart = -1
  const source = body.getReader()
  let ended = false

  const take = () => {
    for (; scan < buffer.length; scan++) {
      const char = buffer[scan]
      if (entryStart < 0) {
        if (/\s|\[|\]|,/.test(char)) {
          let end = scan + 1
          while (end < buffer.length && /\s|\[|\]|,/.test(buffer[end])) end++
          const prefix = buffer.slice(scan, end)
          buffer = buffer.slice(end)
          scan = 0
          return encoder.encode(prefix)
        }
        if (char !== '{') throw new Error('Unexpected get_watch array entry')
        entryStart = scan
        depth = 1
        continue
      }
      if (inString) {
        if (escaped) escaped = false
        else if (char === '\\') escaped = true
        else if (char === '"') inString = false
      } else if (char === '"') inString = true
      else if (char === '{' || char === '[') depth++
      else if (char === '}' || char === ']') {
        if (--depth === 0) {
          const result = transform(`[${buffer.slice(entryStart, scan + 1)}]`)
          buffer = buffer.slice(scan + 1)
          scan = 0
          entryStart = -1
          return encoder.encode(result.slice(1, -1))
        }
      }
    }
    if (entryStart < 0) {
      buffer = ''
      scan = 0
    } else if (entryStart > 0) {
      buffer = buffer.slice(entryStart)
      scan -= entryStart
      entryStart = 0
    }
  }

  // Yield each entry on demand. If YouTube sends player and watch-next
  // together, a large watch-next parse must not delay the player bytes.
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        for (;;) {
          const next = take()
          if (next) {
            controller.enqueue(next)
            return
          }
          if (ended) {
            if (entryStart >= 0) throw new Error('Incomplete get_watch array entry')
            controller.close()
            source.releaseLock()
            return
          }
          const chunk = await source.read()
          ended = chunk.done
          buffer += ended ? decoder.decode() : decoder.decode(chunk.value, { stream: true })
        }
      } catch (error) {
        controller.error(error)
        void source.cancel(error).catch(() => {})
      }
    },
    cancel(reason) { return source.cancel(reason) },
  }, { highWaterMark: 0 })
}
