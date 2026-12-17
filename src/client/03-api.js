    /* ───────────────────────── API ───────────────────────── */

    async function api(path, opts = {}) {
      const { method = 'GET', body, signal, raw = false, timeout = 0 } = opts
      const finalSignal = signal || (timeout > 0 ? AbortSignal.timeout(timeout) : undefined)
      const res = await fetch(BASE + path, {
        method,
        headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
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
        const err = new Error(msg || `请求失败（${res.status}）`)
        err.status = res.status
        err.code = code
        throw err
      }
      if (raw) return res
      return res.json()
    }
