import type { RpcNotification } from 'shared/rpc-types'

// Only terminal failures need acknowledgement, not progress logs, retries or manual stops.
export function taskFailureNotice({ method, params }: RpcNotification) {
  if (method !== 'event.run.status' || params?.source !== 'task' || params.phase !== 'error') return
  const { run_id, error, result, tool_id } = params
  if (typeof run_id !== 'string' || !run_id) return
  const message = result && typeof result === 'object' && 'message' in result ? result.message : undefined
  return {
    id: `task-failure:${run_id}`,
    title: tool_id === 'nikki.all_in_one' ? '一条龙运行失败' : '任务运行失败',
    description: [error, message].find((s): s is string => typeof s === 'string' && Boolean(s.trim()))
      ?? '任务未能完成，请查看运行日志。',
  }
}
