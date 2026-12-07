export const SYNC_INTERVAL_MS = 5 * 60_000
export const KEEPALIVE_INTERVAL_MS = 3 * 60 * 60_000
export const KEEPALIVE_RETRY_MS = 30 * 60_000

export function isJournalAuthFailure(error: unknown): boolean {
  const data = (error as {data?: {reason?: string; detail?: string}} | null)?.data
  return data?.reason === 'journal_auth_expired' ||
    (!data?.reason && data?.detail === '登录已过期，请重新登录') // Older backend.
}

// Data refresh and browser keepalive have independent clocks. A successful
// API read never moves lastVerified: it doesn't refresh the browser session.
export async function syncJournalAccount(
  cached: {lastVerified: number} | undefined, retryAfter: number,
  readData: () => Promise<void>, keepAlive: () => Promise<void>, now = Date.now(),
) {
  if (cached) {
    try {
      await readData()
      if (now < cached.lastVerified + KEEPALIVE_INTERVAL_MS || now < retryAfter) return
    } catch (error) {
      if (!isJournalAuthFailure(error) || now < retryAfter) throw error
    }
  } else if (now < retryAfter) {
    throw new Error('手账会话等待重试')
  }
  await keepAlive()
}
