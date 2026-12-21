import { HttpError } from '../http.js'
import { str } from '../util.js'

/** Git / GitHub 云备份接口：设置读写、创建私有仓库、手动提交并推送、状态查询。 */
export function createGitHandlers(shared) {
  const { git } = shared
  return {
    async gitStatus() {
      return git.status()
    },

    async saveGitSettings(body) {
      const patch = body && typeof body === 'object' ? body : {}
      let saved = null
      let sync = null
      try {
        saved = await git.saveSettings(patch)
      } catch (error) {
        if (error instanceof HttpError) throw error
        throw new HttpError(400, `保存 Git 设置失败：${error && error.message ? error.message : error}`)
      }
      // 配置好远程地址后立即做一次提交 + 推送，让用户马上知道认证和网络是否可用；失败不阻塞保存。
      if (saved.enabled && saved.remoteUrl && (patch.remoteUrl !== undefined || patch.autoSync === true)) {
        try { sync = await git.sync({ kind: 'initial', message: '配置 Git 备份并首次提交' }) } catch (error) {
          sync = { ok: false, error: error && error.message ? error.message : String(error) }
        }
      }
      const status = await git.status()
      return { ok: true, settings: status, sync }
    },

    async createGithubRepo(body) {
      const name = str(body && body.name).trim()
      try {
        return await git.createPrivateRepo({ name: name || 'writing-desk-data' })
      } catch (error) {
        if (error instanceof HttpError) throw error
        throw new HttpError(400, `创建 GitHub 私有仓库失败：${error && error.message ? error.message : error}`)
      }
    },

    /** 第七轮：从 GitHub 私有仓库一键 clone 覆盖恢复（整目录换入，旧数据留 backups/pre-restore-git/）。 */
    async restoreGitFromRemote(body) {
      try {
        return await git.restoreFromRemote(body || {})
      } catch (error) {
        if (error instanceof HttpError) throw error
        throw new HttpError(500, `从 GitHub 恢复失败：${error && error.message ? error.message : error}`)
      }
    },

    async syncGit(body) {
      let result
      try {
        result = await git.syncNow(body || {})
      } catch (error) {
        if (error instanceof HttpError) throw error
        throw new HttpError(500, `Git 同步失败：${error && error.message ? error.message : error}`)
      }
      return { ...result, status: await git.status() }
    },
  }
}
