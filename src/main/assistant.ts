import { app, safeStorage } from 'electron'
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AiCommand, AiResult } from '../shared/insights'
import type { WorkspaceSnapshot } from '../shared/types'
import { StudioAgent } from './agent'
import { askModel, validateProvider, type Provider } from './model'

export class Assistant {
  private path = join(app.getPath('userData'), 'assistant.dat')
  readonly agent: StudioAgent
  constructor(private snapshot: () => WorkspaceSnapshot) {
    this.agent = new StudioAgent(snapshot)
    app.once('before-quit', () => this.agent.stop())
  }
  private async read(): Promise<Provider> {
    if (!existsSync(this.path)) return { endpoint: '', model: '', key: '' }
    try {
      return validateProvider(
        JSON.parse((await safeStorage.decryptStringAsync(readFileSync(this.path))).result)
      )
    } catch {
      throw Error('无法读取本机模型设置，请清除后重新配置')
    }
  }
  async run(cmd: AiCommand): Promise<AiResult> {
    if (cmd.action === 'disable') this.agent.stop()
    if (cmd.action === 'clear') rmSync(this.path, { force: true })
    let p = await this.read()
    let text: string | undefined
    switch (cmd.action) {
      case 'enable':
        await this.agent.start()
        break
      case 'toml':
      case 'config':
        text = this.agent.config(cmd.action === 'toml')
        break
      case 'save': {
        p = validateProvider(cmd)
        if (!(await safeStorage.isAsyncEncryptionAvailable())) throw Error('系统加密不可用，未保存设置')
        const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(p))
        writeFileSync(this.path + '.tmp', encrypted)
        renameSync(this.path + '.tmp', this.path)
        break
      }
      case 'ask':
        if (!p.endpoint || p.endpoint !== cmd.endpoint || p.model !== cmd.model)
          throw Error('模型设置已变更，请重新打开助手')
        text = await askModel(p, cmd.question, this.snapshot())
        break
    }
    return { model: p.model, endpoint: p.endpoint, hasKey: !!p.key, agentUrl: this.agent.url, text }
  }
}
