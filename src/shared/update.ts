export type AppUpdateState = {
  status: 'idle' | 'checking' | 'downloading' | 'ready' | 'installing' | 'up-to-date' | 'error'
  message: string
}
