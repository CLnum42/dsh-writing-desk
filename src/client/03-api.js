    /* ───────────────────────── API ───────────────────────── */

    async function api(path, opts = {}) {
      const { method = 'GET', body, signal, raw = false, timeout = 0 } = opts
      const finalSignal = signal || (timeout > 0 ? AbortSignal.timeout(timeout) : undefined)
      const hdrs = { 'x-wd-lang': getLocale() }
      if (body !== undefined) hdrs['content-type'] = 'application/json'
      const res = await fetch(BASE + path, {
        method,
        headers: hdrs,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        credentials: 'same-origin',
        signal: finalSignal,
      })
      if (!res.ok) {
        let msg = ''
        let code = ''
        let errorKey = ''
        try {
          const txt = await res.text()
          try {
            const j = JSON.parse(txt)
            msg = j.error || j.message || txt
            code = j.code || ''
            errorKey = j.errorKey || ''
          } catch { msg = txt }
        } catch { /* ignore */ }
        const err = new Error(msg || tr('common.requestFailed', { status: (res.status) }))
        err.status = res.status
        err.code = code
        if (errorKey) err.errorKey = errorKey
        throw err
      }
      if (raw) return res
      return res.json()
    }

    /** POST + read a text/event-stream response; `onEvent` receives each parsed `data:` frame. */
    async function postSse(path, body, signal, onEvent) {
      const res = await fetch(BASE + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'text/event-stream', 'x-wd-lang': getLocale() },
        body: JSON.stringify(body || {}),
        signal,
        credentials: 'same-origin',
      })
      if (!res.ok || !res.body) {
        let msg = ''
        try { const j = await res.json(); msg = j.error || '' } catch { /* ignore */ }
        throw new Error(msg || tr('common.requestFailedHTTP', { status: (res.status) }))
      }
      const reader = res.body.getReader()
      const dec = new TextDecoder()
      let buf = ''
      const processFrame = async frame => {
        const data = []
        for (const line of String(frame || '').split(/\r?\n/)) {
          if (!line.startsWith('data:')) continue
          data.push(line.slice(5).replace(/^ /, ''))
        }
        if (!data.length) return
        let evt
        try { evt = JSON.parse(data.join('\n')) } catch { return }
        await onEvent(evt)
      }
      const consume = async flush => {
        for (;;) {
          const m = /\r?\n\r?\n/.exec(buf)
          if (!m) break
          const frame = buf.slice(0, m.index)
          buf = buf.slice(m.index + m[0].length)
          await processFrame(frame)
        }
        if (flush && buf.trim()) {
          const tail = buf
          buf = ''
          await processFrame(tail)
        }
      }
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        await consume(false)
      }
      buf += dec.decode()
      await consume(true)
    }
