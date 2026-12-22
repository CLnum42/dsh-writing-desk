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
        try {
          const txt = await res.text()
          try {
            const j = JSON.parse(txt)
            msg = j.error || j.message || txt
            code = j.code || ''
          } catch { msg = txt }
        } catch { /* ignore */ }
        const err = new Error(translateText(msg || `请求失败（${res.status}）`))
        err.status = res.status
        err.code = code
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
        throw new Error(translateText(msg || `请求失败（HTTP ${res.status}）`))
      }
      const reader = res.body.getReader()
      const dec = new TextDecoder()
      let buf = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        let idx
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          const frame = buf.slice(0, idx)
          buf = buf.slice(idx + 2)
          for (const line of frame.split('\n')) {
            if (!line.startsWith('data:')) continue
            let evt
            try { evt = JSON.parse(line.slice(5).trim()) } catch { continue }
            await onEvent(evt)
          }
        }
      }
    }
