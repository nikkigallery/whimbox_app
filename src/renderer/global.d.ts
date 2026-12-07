import type * as React from 'react'
import type { RpcError, RpcNotification, RpcState } from 'shared/rpc-types'

declare global {
  interface Window {
    App: {
      sayHelloFromBridge: () => void
      username?: string
      onSplashProgress: (callback: (data: { stage: string; message: string }) => void) => () => void
      windowControls: {
        minimize: () => Promise<void>
        minimizeToTray: () => Promise<void>
        toggleMaximize: () => Promise<boolean>
        close: () => Promise<void>
      }
      videoOverlay?: {
        setIgnoreMouseEvents: (ignore: boolean) => Promise<void>
        show: () => Promise<void>
        hide: () => Promise<void>
        getBounds: () => Promise<{ x: number; y: number; width: number; height: number }>
        setBounds: (x: number, y: number, width: number, height: number) => Promise<void>
        getState: () => Promise<{
          visible: boolean
          url: string
          opacity: number
          playPauseKey: string
          seekForwardKey: string
          seekBackwardKey: string
        }>
        setState: (patch: Record<string, unknown>) => Promise<{
          visible: boolean
          url: string
          opacity: number
          playPauseKey: string
          seekForwardKey: string
          seekBackwardKey: string
        }>
        navigate: (url: string) => Promise<{
          visible: boolean
          url: string
          opacity: number
          playPauseKey: string
          seekForwardKey: string
          seekBackwardKey: string
        }>
        executePlaybackCommand: (command: 'toggle_play' | 'seek_forward' | 'seek_backward') => Promise<void>
        focusInput: () => Promise<void>
        onState: (callback: (state: {
          visible: boolean
          url: string
          opacity: number
          playPauseKey: string
          seekForwardKey: string
          seekBackwardKey: string
        }) => void) => () => void
        onNavigate: (callback: (url: string) => void) => () => void
        onPlaybackCommand: (callback: (command: 'toggle_play' | 'seek_forward' | 'seek_backward') => void) => () => void
        onFocusInput: (callback: () => void) => () => void
      }
      mapMaskOverlay?: {
        show: () => Promise<boolean>
        hide: () => Promise<boolean>
        getState: () => Promise<{ active: boolean }>
        getCursorPosition: () => Promise<{ x: number; y: number } | null>
        onStateChanged: (
          callback: (state: { active: boolean }) => void
        ) => () => void
        setIgnoreMouseEvents: (ignore: boolean) => Promise<void>
      }
      pearPalLogin: {
        open: (region: 'cn' | 'oversea') => Promise<unknown>
        clear: (region: 'cn' | 'oversea') => Promise<unknown>
      }
      toolbar: { get(): Promise<string>; onLine(cb: (line: string) => void): () => void }
      journal: { accounts(): Promise<{uids:string[]; problems:Record<string,string>}>; logout(uid:string):Promise<void>; onChanged(cb:()=>void):()=>void; refresh(uid:string): Promise<boolean>; login(uid?:string, region?:"cn"|"oversea"): Promise<{uid: string}> }
      launcher: {
        openExternal: (url: string) => Promise<{
          success: boolean
          error?: string
        }>
        getAuthPort: () => Promise<number>
        detectPythonEnvironment: () => Promise<{
          installed: boolean
          command?: string
          version?: string
          path?: string
          pipAvailable?: boolean
          message?: string
        }>
        setupPythonEnvironment: () => Promise<{
          installed: boolean
          command?: string
          version?: string
          path?: string
          pipAvailable?: boolean
          message?: string
        }>
        selectWhlFile: () => Promise<string | null>
        selectImageFile: () => Promise<string | null>
        getImagePreview: (imagePath: string) => Promise<string | null>
        installWhl: (wheelPath: string, deleteWheel?: boolean) => Promise<unknown>
        downloadAndInstallWhl: (url: string, md5?: string) => Promise<unknown>
        getBackendStatus: () => Promise<{
          installed: boolean
          version: string | null
          installedAt: number | null
          packageName: string | null
          entryPoint: string | null
        }>
        launchBackend: () => Promise<unknown>
        stopBackend: () => Promise<unknown>
        getAutoStart: () => Promise<boolean>
        setAutoStart: (enabled: boolean) => Promise<boolean>
        getCompatibilityMode: () => Promise<boolean>
        setCompatibilityMode: (enabled: boolean) => Promise<boolean>
        runUninstaller: () => Promise<unknown>
        getAppVersion: () => Promise<string>
        getAnnouncements: () => Promise<{
          announcements: Array<{ title: string; url?: string; created_at: string }>
          hash: string
        }>
        apiRequest: (
          endpoint: string,
          options?: { method?: string; data?: Record<string, unknown>; requireAuth?: boolean },
        ) => Promise<unknown>
        getAuthState: () => Promise<{
          user: { id: number; username: string; avatar?: string; is_vip: boolean; vip_expiry_data?: string }
        } | null>
        logout: () => Promise<void>
        onDownloadProgress: (callback: (data: { progress: number }) => void) => void
        onInstallProgress: (
          callback: (data: { output: string; isError?: boolean }) => void,
        ) => void
        onPythonSetup: (callback: (data: { stage: string; message: string }) => void) => void
        onLaunchBackendEnd: (callback: (data: { message: string }) => void) => void
        onAuthState: (
          callback: (data: {
            user: { id: number; username: string; avatar?: string; is_vip: boolean; vip_expiry_data?: string }
          } | null) => void,
        ) => void
        syncSubscribedScripts: (
          scriptsData: { scripts: Array<{ name: string; md5: string; id: number }> },
          options?: { emitNoChangeSuccess?: boolean },
        ) => Promise<unknown>
        downloadScript: (item: { name: string; md5: string; scriptId?: number }) => Promise<void>
        deleteScript: (md5: string) => Promise<void>
        getScriptsMetadata: () => Promise<Record<string, { md5: string; scriptId?: number }> | null>
        openScriptsFolder: () => Promise<void>
        openLogsFolder: () => Promise<void>
        onTaskProgress: (
          callback: (data: {
            status: string
            title?: string
            message?: string
            progress?: number
            error?: string
          }) => void,
        ) => () => void
      }
      rpc: {
        getState: () => Promise<RpcState>
        getSessionId: () => Promise<string | null>
        setSessionId: (id: string | null) => Promise<void>
        onSessionId: (callback: (id: string | null) => void) => () => void
        request: <T = unknown>(
          method: string,
          params?: Record<string, unknown>,
        ) => Promise<T>
        requestStream: (
          method: string,
          params: Record<string, unknown> | undefined,
          onStreamEvent: (data: RpcNotification) => void,
        ) => Promise<unknown>
        notify: (method: string, params?: Record<string, unknown>) => void
        onState: (callback: (data: { state: RpcState }) => void) => () => void
        onNotification: (callback: (data: RpcNotification) => void) => () => void
        onResponse: (
          callback: (data: { id: number; result?: unknown; error?: RpcError }) => void,
        ) => () => void
        onError: (callback: (data: { message: string; error?: unknown }) => void) => () => void
      }
    }
  }
}

declare namespace JSX {
  interface IntrinsicElements {
    webview: React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement> & {
      src?: string
      allowpopups?: boolean | string
      partition?: string
      webpreferences?: string
    }
  }
}
