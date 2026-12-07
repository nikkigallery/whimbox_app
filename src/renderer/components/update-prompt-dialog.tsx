import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from 'renderer/components/ui/dialog'
import { Button } from 'renderer/components/ui/button'

export function UpdatePromptDialog({ open, onClose, onInstall, onExit }: {
  open: boolean
  onClose: () => void
  onInstall: () => void
  onExit: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={value => !value && onClose()}>
      <DialogContent showCloseButton>
        <DialogHeader>
          <DialogTitle>退出前安装更新？</DialogTitle>
          <DialogDescription>
            更新包已下载完成。现在安装，下次打开即可使用新版本。
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>取消</Button>
          <Button variant="outline" onClick={onExit}>仅退出</Button>
          <Button onClick={onInstall}>安装并退出</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
