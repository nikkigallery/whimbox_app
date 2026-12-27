import type { RpcClient } from './rpc-client'

export class OneDragonLauncher {
  private pending = false
  private starting = false

  constructor(private readonly rpc: Pick<RpcClient, 'sendRequest'>) {}

  async onLaunch(argv: string[], sessionId: string | null) {
    // Windows 上 Electron 会将 second-instance 中的开关名转成小写。
    const requested = argv.some(
      arg =>
        arg === 'startOneDragon' || arg.toLowerCase() === '--startonedragon'
    )
    if (!requested) return

    if (!sessionId) {
      this.pending = true
      return
    }
    await this.start(sessionId, 'second-instance')
  }

  async onSessionReady(sessionId: string) {
    if (!this.pending) return
    // 先消费启动请求，避免窗口重载或 RPC 重连后再次执行。
    this.pending = false
    await this.start(sessionId, 'startup')
  }

  private async start(
    sessionId: string,
    source: 'startup' | 'second-instance'
  ) {
    if (this.starting) return
    this.starting = true
    try {
      if (source === 'startup') {
        // 后端在 session.create 时已按配置启动一条龙，即使任务很快结束也不要重复提交。
        const { value } = await this.rpc.sendRequest<{
          value: { value: unknown }
        }>('config.get', {
          path: 'OneDragon.auto_start',
        })
        // 与后端 get_bool 一致，只有字符串配置会启用自动运行。
        const autoStart = value.value
        if (
          typeof autoStart === 'string' &&
          ['true', '1', 'yes', 'on'].includes(autoStart.toLowerCase())
        )
          return
      }

      const session = await this.rpc.sendRequest<{ state: string }>(
        'session.get',
        { session_id: sessionId }
      )
      if (session.state !== 'IDLE') return

      await this.rpc.sendRequest('task.run', {
        session_id: sessionId,
        tool_id: 'nikki.all_in_one',
        input: {},
      })
    } finally {
      this.starting = false
    }
  }
}
