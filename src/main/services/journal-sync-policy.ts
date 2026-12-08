export const SYNC_INTERVAL_MS = 5 * 60_000
export const KEEPALIVE_INTERVAL_MS = 3 * 60 * 60_000
export const KEEPALIVE_RETRY_MS = 30 * 60_000

export function isJournalAuthFailure(error: unknown): boolean {
  const data = (error as {data?: {reason?: string; detail?: string}} | null)?.data
  return data?.reason === 'journal_auth_expired' ||
    (!data?.reason && data?.detail === '登录已过期，请重新登录') // Older backend.
}

export function isJournalUnavailable(error: unknown): boolean {
  return (error as {data?: {reason?: string}} | null)?.data?.reason === 'journal_unavailable'
}

// Data refresh and browser keepalive have independent clocks. A successful
// API read never moves lastVerified: it doesn't refresh the browser session.
export async function syncJournalAccount(
  cached: {lastVerified: number} | undefined, retryAfter: number,
  readData: () => Promise<void>, keepAlive: () => Promise<void>, now = Date.now(),
  waitForRetry = () => new Promise<void>(resolve => setTimeout(resolve, 2000)),
) {
  if (!cached) {
    if (now < retryAfter) throw new Error('手账会话等待重试')
    return keepAlive()
  }
  try {
    try {
      await readData()
    } catch (error) {
      if (!isJournalUnavailable(error)) throw error
      await waitForRetry()
      await readData()
    }
  } catch (error) {
    if (!isJournalAuthFailure(error) || now < retryAfter) throw error
    return keepAlive() // No fresh data: renewal is required and failures are user-visible.
  }
  if (now >= cached.lastVerified + KEEPALIVE_INTERVAL_MS && now >= retryAfter) {
    try {
      await keepAlive()
    } catch {
      // The API already verified these credentials and saved fresh data.
      // The caller sets the browser retry cooldown; do not report a failed data sync.
    }
  }
}
