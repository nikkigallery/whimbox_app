import type { RpcNotification } from 'shared/rpc-types'

// Only terminal failures need acknowledgement, not progress logs, retries or manual stops.
export function taskFailureNotice({ method, params }: RpcNotification) {
  if (method !== 'event.run.status' || params?.source !== 'task' || params.phase !== 'error') return
  const { run_id, error, result, tool_id } = params
  if (typeof run_id !== 'string' || !run_id) return
  const message = result && typeof result === 'object' && 'message' in result ? result.message : undefined
  const title =
    tool_id === 'nikki.all_in_one'
      ? '一条龙运行失败'
      : tool_id === 'nikki.load_path'
        ? '跑图路线运行失败'
        : tool_id === 'nikki.run_macro'
          ? '宏运行失败'
          : '任务运行失败'
  return {
    id: `task-failure:${run_id}`,
    title,
    description: [error, message].find((s): s is string => typeof s === 'string' && Boolean(s.trim()))
      ?? '任务未能完成，请查看运行日志。',
  }
}

export function taskCompletionNotice({ method, params }: RpcNotification) {
  if (method !== 'event.run.status' || params?.source !== 'task' || params.phase !== 'completed') return
  const { run_id, result, tool_id } = params
  if (tool_id !== 'nikki.load_path') return
  if (typeof run_id !== 'string' || !run_id) return
  const message = result && typeof result === 'object' && 'message' in result ? result.message : undefined
  return {
    id: `task-complete:${run_id}`,
    title: '跑图路线运行完成',
    description: typeof message === 'string' && message.trim() ? message.trim() : '自动跑图已完成',
  }
}
