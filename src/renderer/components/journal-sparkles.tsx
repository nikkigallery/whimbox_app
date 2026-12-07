import { useState } from 'react'
import { Check } from 'lucide-react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from 'renderer/components/ui/select'
export type SparkleSuit = {
  id: string
  name: string
  rows: { color: string; parts: ({ icon?: string; owned: boolean } | null)[] }[]
}
const colors: Record<string, string> = {
  白色: '#f6f4ef',
  粉色: '#e9a2b8',
  红色: '#e47d77',
  黄色: '#e8c27e',
  蓝色: '#88baca',
  绿色: '#93c59c',
  紫色: '#ba9cd1',
  彩色: 'conic-gradient(#e9a2b8 0 25%,#e8c27e 25% 50%,#93c59c 50% 75%,#88baca 75%)',
}
const parts = ['头部', '手部', '脚部']
function count(s: SparkleSuit) {
  const cells = s.rows.flatMap(row => row.parts).filter(c => c != null)
  return { owned: cells.filter(c => c.owned).length, total: cells.length }
}
export function JournalSparkles({ suits }: { suits: SparkleSuit[] }) {
  const [id, select] = useState('')
  const suit = suits.find(s => s.id === id) || suits[0]
  if (!suit)
    return (
      <>
        <h2 className="font-semibold">闪光统计</h2>
        <p className="mt-3 text-sm text-slate-500">
          暂无闪光明细，请先同步手账。
        </p>
      </>
    )
  const stats = suits.map(s => ({ ...s, ...count(s) }))
  return (
    <div className="space-y-4">
      <header className="flex min-w-0 items-center gap-3">
        <h2 className="shrink-0 font-semibold">闪光统计</h2>
        <p className="shrink-0 text-sm text-muted-foreground tabular-nums">
          总收集进度　{stats.reduce((n, s) => n + s.owned, 0)} /{' '}
          {stats.reduce((n, s) => n + s.total, 0)}
        </p>

        <Select value={suit.id} onValueChange={select}>
          <SelectTrigger
            aria-label="选择闪光套装"
            className="ml-auto w-56 min-w-0 max-w-[45%] rounded-xl"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {stats.map(s => (
              <SelectItem key={s.id} value={s.id}>
                {s.name} · {s.owned}/{s.total}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </header>
      <table className="w-full max-w-md table-fixed text-center text-sm">
        <thead>
          <tr>
            {['配色', ...parts].map(k => (
              <th key={k} className="pb-2">
                {k}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {suit.rows.map(row => (
            <tr key={row.color} className="border-t">
              <th scope="row">
                <span
                  title={row.color}
                  aria-label={row.color}
                  role="img"
                  className="inline-block size-5 rounded-full border shadow-inner align-middle"
                  style={{ background: colors[row.color] ?? '#aaa' }}
                />
              </th>
              {row.parts.map((cell, i) => (
                <td key={i} className="py-1">
                  {cell ? (
                    <span
                      role="img"
                      title={
                        row.color +
                        ' · ' +
                        parts[i] +
                        ' · ' +
                        (cell.owned ? '已收集' : '未收集')
                      }
                      aria-label={parts[i] + (cell.owned ? '已收集' : '未收集')}
                      className="relative inline-flex size-12 items-center justify-center rounded-lg border bg-muted/40"
                    >
                      {cell.icon?.startsWith('https://') && (
                        <img
                          src={cell.icon}
                          loading="lazy"
                          alt=""
                          className={
                            'size-10 object-contain ' +
                            (!cell.owned ? 'opacity-35' : '')
                          }
                        />
                      )}
                      {cell.owned && (
                        <span className="absolute bottom-0 right-0 rounded-br-lg rounded-tl-md bg-emerald-600 px-0.5 text-white">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}
                    </span>
                  ) : (
                    '—'
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
