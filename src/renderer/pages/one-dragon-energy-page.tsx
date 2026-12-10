import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { closestCenter, DndContext, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import type { DragEndEvent } from '@dnd-kit/core'
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CircleHelp, GripVertical, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { MultiSelectInput } from 'renderer/components/config-form-fields'
import { ScrollCenterLayout } from 'renderer/components/scroll-center-layout'
import { SettingsPageLayout } from 'renderer/components/settings-page-layout'
import { Button } from 'renderer/components/ui/button'
import { Checkbox } from 'renderer/components/ui/checkbox'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from 'renderer/components/ui/tooltip'
import {
  Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList,
} from 'renderer/components/ui/combobox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from 'renderer/components/ui/select'
import type { IpcRpcClient } from 'renderer/lib/ipc-rpc'
import { cn } from 'renderer/lib/utils'

type EnergyType = 'weekly' | 'monster' | 'bless' | 'material' | 'zhaoxi'
type EnergyItem = {
  id: string
  type: EnergyType
  enabled: boolean
  target: string | string[]
  count: number | 'remaining'
}
type Preferences = { double_priority: boolean; default_monster: string; default_bless: string; material_cost: string }
type Response = Preferences & { items: EnergyItem[]; options: Record<string, string[]> }
type Props = { rpcClient: IpcRpcClient; backendReloadVersion?: number }
type EnergyRowProps = {
  item: EnergyItem
  index: number
  total: number
  options: Record<string, string[]>
  onUpdate: (patch: Partial<EnergyItem>) => void
  onRemove: () => void
}
type SearchableChoiceProps = {
  label: string
  value: string
  options: string[]
  onChange: (value: string) => void
  className?: string
}

const labels: Record<EnergyType, string> = {
  weekly: '周本', monster: '魔物试炼幻境', bless: '祝福闪光幻境',
  material: '素材激化幻境', zhaoxi: '完成朝夕心愿',
}
const addable: EnergyType[] = ['monster', 'bless', 'material']
const DEFAULT_MATERIAL_COST = '数量最多的材料'

const createItemId = () => globalThis.crypto?.randomUUID?.()
  ?? `energy_${Date.now()}_${Math.random().toString(16).slice(2)}`

function SearchableChoice({ label, value, options, onChange, className }: SearchableChoiceProps) {
  const [query, setQuery] = useState(value)
  useEffect(() => setQuery(value), [value])

  return <Combobox items={options} value={options.includes(value) ? value : null}
    inputValue={query} onInputValueChange={setQuery}
    onOpenChange={(open) => { if (!open) setQuery(value) }}
    onValueChange={(selected) => {
      if (typeof selected !== 'string' || !options.includes(selected)) return
      setQuery(selected)
      onChange(selected)
    }}>
    <ComboboxInput className={className} aria-label={label} placeholder="输入关键字筛选"
      onFocus={(event) => event.currentTarget.select()}
      onBlur={() => setQuery(value)} />
    <ComboboxContent>
      <ComboboxList>
        {(option) => <ComboboxItem key={option} value={option}>{option}</ComboboxItem>}
      </ComboboxList>
      <ComboboxEmpty>没有匹配项</ComboboxEmpty>
    </ComboboxContent>
  </Combobox>
}

function EnergyRow({ item, index, total, options, onUpdate, onRemove }: EnergyRowProps) {
  const fixed = index < 3
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    disabled: fixed,
  })
  const style: CSSProperties = {
    transform: transform
      ? `translate3d(${transform.x}px, ${transform.y}px, 0) scaleX(${transform.scaleX}) scaleY(${transform.scaleY})`
      : undefined,
    transition,
  }
  const available = options[item.type] ?? []
  const max = item.type === 'monster' && item.target === '无畏心芒' ? 3 : 99
  const canRemain = index === total - 1

  return <div ref={setNodeRef} style={style} className={cn(
    'flex min-w-0 flex-nowrap items-center gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-3 dark:border-slate-800 dark:bg-slate-950/40',
    isDragging && 'border-pink-300 shadow-lg ring-2 ring-pink-200/70 dark:border-pink-700 dark:ring-pink-900/60',
  )}>
    <Button type="button" variant="ghost" size="icon-sm"
      className={cn('rounded-xl text-slate-400 dark:text-slate-500', !fixed && 'cursor-grab hover:text-slate-600 active:cursor-grabbing dark:hover:text-slate-200')}
      disabled={fixed} aria-label={fixed ? '固定顺序' : '拖拽排序'}
      {...(!fixed ? { ...attributes, ...listeners } : {})}>
      <GripVertical className="size-4" />
    </Button>
    <span className="w-6 shrink-0 text-sm text-muted-foreground">{index + 1}</span>
    {fixed ? <span className="min-w-28 shrink-0 whitespace-nowrap text-sm font-medium">{labels[item.type]}</span> :
      <Select value={item.type} onValueChange={(value) => {
        const type = value as EnergyType
        onUpdate({ type, target: options[type]?.[0] ?? '', count: 1 })
      }}><SelectTrigger className="w-36 shrink-0 rounded-xl"><SelectValue /></SelectTrigger><SelectContent>
        {addable.map((type) => <SelectItem key={type} value={type}>{labels[type]}</SelectItem>)}
      </SelectContent></Select>}
    {item.type === 'weekly' ? <MultiSelectInput options={available} searchable
      label="周本目标" placeholder="选择周本" className="w-auto min-w-28 flex-1"
      value={Array.isArray(item.target) ? item.target : item.target ? [item.target] : []}
      onChange={(target) => onUpdate({ target })} /> : item.type !== 'zhaoxi' && <>
      <SearchableChoice label={`${labels[item.type]}目标`} value={typeof item.target === 'string' ? item.target : ''} options={available}
        onChange={(target) => onUpdate({ target })} className="min-w-28 flex-1 rounded-xl" />
      {canRemain && <Select value={item.count === 'remaining' ? 'remaining' : 'fixed'}
        onValueChange={(value) => onUpdate({ count: value === 'remaining' ? 'remaining' : 1 })}>
        <SelectTrigger className="w-36 shrink-0 rounded-xl"><SelectValue /></SelectTrigger><SelectContent>
          <SelectItem value="fixed">指定次数</SelectItem><SelectItem value="remaining">消耗剩余能量</SelectItem>
        </SelectContent></Select>}
      {item.count !== 'remaining' && <label className="flex shrink-0 items-center gap-1 whitespace-nowrap text-sm text-muted-foreground">
        <input key={`${item.id}-${item.count}`} aria-label="挑战次数" type="text" inputMode="numeric" pattern="[0-9]*" defaultValue={item.count}
          onInput={(event) => { event.currentTarget.value = event.currentTarget.value.replace(/\D/g, '') }}
          onBlur={(event) => {
            const count = Math.min(max, Math.max(1, Number(event.target.value) || 1))
            event.currentTarget.value = String(count)
            onUpdate({ count })
          }} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
          className="h-9 w-12 rounded-md border border-input bg-background px-2 text-sm" />
        <span>次</span>
      </label>}
    </>}
    <label className="ml-auto flex shrink-0 items-center gap-2 whitespace-nowrap text-xs text-slate-500">
      <Checkbox checked={item.enabled} onCheckedChange={(checked) => onUpdate({ enabled: checked === true })}
        className="data-[state=checked]:bg-pink-400 data-[state=checked]:border-pink-400 data-[state=checked]:text-white" />
      启用
    </label>
    {!fixed && <Button type="button" variant="outline" size="icon-sm" className="rounded-xl text-red-500 hover:text-red-600"
      onClick={onRemove} aria-label="删除项目" title="删除项目"><Trash2 className="size-4" /></Button>}
  </div>
}

export function OneDragonEnergyPage({ rpcClient, backendReloadVersion }: Props) {
  const [items, setItems] = useState<EnergyItem[]>([])
  const [prefs, setPrefs] = useState<Preferences>({ double_priority: true, default_monster: '无畏心芒',
    default_bless: '理想之城', material_cost: DEFAULT_MATERIAL_COST })
  const [options, setOptions] = useState<Record<string, string[]>>({})
  const [loading, setLoading] = useState(true)
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve())
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }))
  const ids = useMemo(() => items.map((item) => item.id), [items])

  useEffect(() => {
    let active = true
    setLoading(true)
    rpcClient.sendRequest<Response>('one_dragon.energy.get', {}).then((result) => {
      if (!active) return
      setItems(result.items)
      setPrefs({ double_priority: result.double_priority ?? true, default_monster: result.default_monster ?? '无畏心芒',
        default_bless: result.default_bless ?? '理想之城', material_cost: result.material_cost })
      setOptions(result.options)
    }).catch(() => {
      if (active) toast.error('加载体力分配失败')
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [rpcClient, backendReloadVersion])

  const commit = useCallback((next: EnergyItem[]) => {
    setItems(next)
    saveQueue.current = saveQueue.current.catch(() => undefined).then(() =>
      rpcClient.sendRequest('one_dragon.energy.update', { items: next })
    ).catch(() => toast.error('保存体力分配失败，请重新打开页面确认配置'))
  }, [rpcClient])

  const updatePrefs = (patch: Partial<Preferences>) => {
    setPrefs((previous) => ({ ...previous, ...patch }))
    saveQueue.current = saveQueue.current.catch(() => undefined).then(() =>
      rpcClient.sendRequest('one_dragon.energy.update', patch)
    ).catch(() => toast.error('保存幻境设置失败，请重新打开页面确认配置'))
  }

  const update = (index: number, patch: Partial<EnergyItem>) => {
    const next = items.map((item, i) => i === index ? { ...item, ...patch } : item)
    const limit = next[index].type === 'weekly' ? 1
      : next[index].type === 'monster' && next[index].target === '无畏心芒' ? 3 : 99
    if (typeof next[index].count === 'number' && next[index].count > limit) next[index].count = limit
    commit(next)
  }

  const add = () => {
    const next = items.map((item) => item.count === 'remaining' ? { ...item, count: 1 } : item)
    const newItem: EnergyItem = {
      id: createItemId(), type: 'material', enabled: true,
      target: options.material?.[0] ?? '闪亮泡泡', count: 1,
    }
    commit([...next, newItem])
  }

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const from = items.findIndex((item) => item.id === active.id)
    const to = items.findIndex((item) => item.id === over.id)
    if (from < 3 || to < 3) return
    const next = arrayMove(items, from, to)
    if (next.some((item, i) => item.count === 'remaining' && i !== next.length - 1)) {
      toast.error('请先取消末项的“消耗剩余能量”再调整顺序')
      return
    }
    commit(next)
  }

  return <ScrollCenterLayout scrollOuter={false} innerClassName="flex flex-1 min-h-0 flex-col px-10 py-8">
    <SettingsPageLayout className="flex-1 min-h-0" contentClassName="min-h-0 flex-1 overflow-hidden" scrollable={false} title="体力分配"
      description="前三项固定位置；新增项目可拖拽排序，末项可消耗剩余能量。"
      actions={<Button type="button" variant="outline" className="rounded-xl" onClick={add} disabled={loading || items.length < 3}>新增项目</Button>}>
      {loading ? <p className="text-sm text-muted-foreground">加载中...</p> : <>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto [scrollbar-gutter:stable]">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={ids} strategy={verticalListSortingStrategy}>
              <div className="space-y-2 pb-2">
                {items.map((item, index) => <EnergyRow key={item.id} item={item} index={index} total={items.length}
                  options={options} onUpdate={(patch) => update(index, patch)}
                  onRemove={() => commit(items.filter((_, i) => i !== index))} />)}
              </div>
            </SortableContext>
          </DndContext>
          <div className="mt-auto shrink-0 space-y-3 rounded-xl border border-slate-100 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/40">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 text-sm font-medium">
                默认设置
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button type="button" aria-label="说明"
                        className="inline-flex size-5 cursor-help items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-ring">
                        <CircleHelp className="size-4" aria-hidden="true" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent
                      side="top"
                      sideOffset={4}
                      collisionPadding={8}
                      className="w-max max-w-[var(--radix-tooltip-content-available-width)] text-wrap"
                    >
                      如果上方体力计划中没有设置某幻境，当遇到朝夕心愿或双倍活动时，会按下方的设置进行挑战
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>
              <label className="flex shrink-0 items-center gap-2 whitespace-nowrap text-xs text-slate-500">
                <Checkbox checked={prefs.double_priority} aria-label="启用双倍活动优先"
                  onCheckedChange={(v) => updatePrefs({ double_priority: v === true })}
                  className="data-[state=checked]:bg-pink-400 data-[state=checked]:border-pink-400 data-[state=checked]:text-white" />
                启用
              </label>
            </div>
            {([
              ['default_monster', 'default_monster', 'monster', '魔物试炼幻境默认关卡'],
              ['default_bless', 'default_bless', 'bless', '祝福闪光幻境默认关卡'],
              ['material_cost', 'material_cost', 'material_cost', '素材激化幻境默认消耗材料'],
            ] as const).map(([key, group, fallbackGroup, label]) => <div key={key} className="flex items-center justify-between gap-3">
              <span className="shrink-0 text-sm font-medium">{label}</span>
              <SearchableChoice label={label} value={prefs[key]} options={options[group] ?? options[fallbackGroup] ?? []}
                onChange={(v) => updatePrefs({ [key]: v })} className="w-64 rounded-xl" />
            </div>)}
          </div>
        </div>
      </>}
    </SettingsPageLayout>
  </ScrollCenterLayout>
}
