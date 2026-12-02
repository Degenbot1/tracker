'use client'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useApi, api, useStored } from '../hooks.ts'
import Modal from '../Modal.tsx'
import Activity from './Activity.tsx'
import CopyBtn, { copyText } from '../CopyBtn.tsx'
import { usd, compact, pct, num, ago, short } from '@/lib/format.ts'

const SUBS = [
  { k: 'owned', label: 'Nostri' },
  { k: 'kol', label: 'KOL' },
  { k: 'watched', label: 'Sorvegliati' },
  { k: 'linked', label: 'Collegati' },
] as const
// Sections a wallet can be moved to by hand ("Collegati" needs a KOL, so the indexer fills it).
const TARGETS = SUBS.filter((s) => s.k !== 'linked')

type Sort = { k: string; d: 1 | -1 }
// Sort options per section: key on the row, label in the menu.
const SORTS: Record<string, [string, string][]> = {
  owned: [['pct', '% supply'], ['remaining', 'Rimasto del massimo'], ['value_usd', 'Valore a mercato'], ['exit_native', 'Exit'], ['native', 'Saldo HYPE'], ['trades', 'Trade'], ['last_ts', 'Ultima attività'], ['name', 'Nome']],
  kol: [['held_total', 'In mano (con collegati)'], ['sent', 'Ricevuti da noi'], ['remaining', 'Rimasto del massimo'], ['sold_all', 'Venduti in totale'], ['sold', 'Venduti dal KOL'], ['linked_sold', 'Venduti dai collegati'], ['moved', 'Passati ai collegati'], ['other_out', 'Altre uscite'], ['last_ts', 'Ultima attività'], ['name', 'Nome']],
  watched: [['pct', '% supply'], ['remaining', 'Rimasto del massimo'], ['value_usd', 'Valore a mercato'], ['received', 'Ricevuti'], ['sent', 'Usciti'], ['trades', 'Trade'], ['last_ts', 'Ultima attività'], ['name', 'Nome']],
}
SORTS.linked = SORTS.watched
const DEFAULT_SORT: Record<string, Sort> = { owned: { k: 'pct', d: -1 }, kol: { k: 'held_total', d: -1 }, watched: { k: 'pct', d: -1 }, linked: { k: 'pct', d: -1 } }

function sortRows<T extends Record<string, any>>(rows: T[], s: Sort): T[] {
  const val = (r: T): number | string | null => {
    if (s.k === 'name') return (r.name || r.address || '').toLowerCase()
    if (s.k === 'last_ts') return r.last_ts ? new Date(r.last_ts).getTime() : null
    const v = r[s.k]
    return v == null || (typeof v === 'number' && !isFinite(v)) ? null : v
  }
  return rows.slice().sort((a, b) => {
    const x = val(a), y = val(b)
    if (x == null && y == null) return 0
    if (x == null) return 1 // empty values always last
    if (y == null) return -1
    return (x < y ? -1 : x > y ? 1 : 0) * s.d
  })
}

type Sel = {
  has: (a: string) => boolean
  toggle: (a: string, e?: React.MouseEvent) => void
  setMany: (addrs: string[], on: boolean) => void
}

export default function Wallets({ token, refresh, onChanged }: { token: any; refresh: number; onChanged: () => void }) {
  const [sub, setSub] = useStored<string>('lt.walletCat', 'owned')
  const [sorts, setSorts] = useStored<Record<string, Sort>>('lt.walletSort', DEFAULT_SORT)
  const [search, setSearch] = useState('')
  const [adding, setAdding] = useState(false)
  const [groupsOpen, setGroupsOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [order, setOrder] = useState<string[]>([]) // addresses in the order shown, for shift-click ranges
  const lastClicked = useRef<string | null>(null)
  const { data, reload } = useApi<any>(`/api/tokens/${token.id}/wallets?r=${refresh}`)
  const wallets: any[] = data?.wallets ?? []
  const counts = data?.counts ?? {}
  const sort = sorts[sub] ?? DEFAULT_SORT[sub]
  const setSort = (s: Sort) => setSorts({ ...sorts, [sub]: s })

  useEffect(() => { setSelected(new Set()); lastClicked.current = null }, [sub, token.id])

  async function recalc() {
    setBusy(true)
    try { await api(`/api/tokens/${token.id}/recalc`); await reload(); onChanged() } finally { setBusy(false) }
  }
  async function edit(address: string, patch: any) {
    await api(`/api/tokens/${token.id}/wallets/${address}`, 'PATCH', patch)
    reload(); onChanged()
  }
  async function bulk(addresses: string[], patch: any) {
    await api(`/api/tokens/${token.id}/wallets`, 'PATCH', { addresses, ...patch })
    setSelected(new Set()); reload(); onChanged()
  }
  async function remove(addresses: string[]) {
    await api(`/api/tokens/${token.id}/wallets`, 'DELETE', { addresses })
    setSelected(new Set()); reload(); onChanged()
  }

  const sel: Sel = {
    has: (a) => selected.has(a),
    toggle: (a, e) => {
      const next = new Set(selected)
      const on = !next.has(a)
      if (e?.shiftKey && lastClicked.current) {
        const i = order.indexOf(lastClicked.current), j = order.indexOf(a)
        if (i >= 0 && j >= 0) for (const x of order.slice(Math.min(i, j), Math.max(i, j) + 1)) on ? next.add(x) : next.delete(x)
      } else on ? next.add(a) : next.delete(a)
      lastClicked.current = a
      setSelected(next)
    },
    setMany: (addrs, on) => {
      const next = new Set(selected)
      for (const a of addrs) on ? next.add(a) : next.delete(a)
      setSelected(next)
    },
  }

  const q = search.toLowerCase()
  const filtered = wallets.filter((w) => w.category === sub && (!q || w.address.includes(q) || (w.name ?? '').toLowerCase().includes(q)))
  const common = { token, sel, sort, setSort, onOrder: setOrder, onEdit: edit, onMove: (a: string, c: string) => bulk([a], { category: c }), onRemove: (a: string) => remove([a]) }
  const picked = [...selected]

  return (
    <>
      <div className="toolbar">
        <div className="seg">
          {SUBS.map((s) => (
            <button key={s.k} className={sub === s.k ? 'on' : ''} onClick={() => setSub(s.k)}>{s.label} <span className="count">{counts[s.k] ?? 0}</span></button>
          ))}
        </div>
        <button className="btn primary" onClick={() => setAdding(true)}>+ Aggiungi</button>
        {sub === 'owned' && <button className="btn" disabled={busy} onClick={recalc}>{busy ? 'Ricalcolo…' : '↻ Ricalcola'}</button>}
        {sub === 'owned' && <button className="btn" onClick={() => setGroupsOpen(true)}>Gruppi</button>}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
          <label className="faint" style={{ fontSize: 11 }}>Ordina per</label>
          <select className="input" style={{ height: 28, width: 170, padding: '0 8px' }} value={sort.k} onChange={(e) => setSort({ k: e.target.value, d: e.target.value === 'name' ? 1 : -1 })}>
            {SORTS[sub].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <button className="btn icon" title={sort.d === -1 ? 'Dal più alto' : 'Dal più basso'} onClick={() => setSort({ ...sort, d: sort.d === -1 ? 1 : -1 })}>{sort.d === -1 ? '↓' : '↑'}</button>
          <input className="input" style={{ width: 180 }} placeholder="Cerca wallet…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>
      {picked.length > 0 && (
        <BulkBar n={picked.length} sub={sub} groups={token.groups} onClear={() => setSelected(new Set())}
          onCopy={() => copyText(picked.join('\n'))} onMove={(c) => bulk(picked, { category: c })} onGroup={(g) => bulk(picked, { group_id: g })} onRemove={() => remove(picked)} />
      )}
      <div className="scroll">
        {sub === 'owned' && <Owned {...common} wallets={filtered} groupExits={data?.group_exits} groups={token.groups} />}
        {sub === 'kol' && <Kols {...common} refresh={refresh} search={q} />}
        {(sub === 'watched' || sub === 'linked') && <Plain {...common} wallets={filtered} linked={sub === 'linked'} all={wallets} sub={sub} />}
      </div>
      {adding && <AddWallets token={token} category={sub === 'linked' ? 'watched' : sub} onClose={() => setAdding(false)} onDone={() => { setAdding(false); reload(); onChanged() }} />}
      {groupsOpen && <Groups token={token} onClose={() => setGroupsOpen(false)} onDone={() => { reload(); onChanged() }} />}
    </>
  )
}

function BulkBar({ n, sub, groups, onClear, onCopy, onMove, onGroup, onRemove }: {
  n: number; sub: string; groups: any[]; onClear: () => void; onCopy: () => void; onMove: (c: string) => void; onGroup: (g: number | null) => void; onRemove: () => void
}) {
  const [confirm, setConfirm] = useState(false)
  const [copied, setCopied] = useState(false)
  useEffect(() => { setConfirm(false); setCopied(false) }, [n])
  return (
    <div className="bulkbar">
      <b>{n} {n === 1 ? 'selezionato' : 'selezionati'}</b>
      <button className="btn" onClick={() => { onCopy(); setCopied(true) }}>{copied ? 'Copiati ✓' : n === 1 ? 'Copia indirizzo' : `Copia ${n} indirizzi`}</button>
      <span className="faint">Sposta in</span>
      <div className="seg">
        {TARGETS.filter((t) => t.k !== sub).map((t) => <button key={t.k} onClick={() => onMove(t.k)}>{t.label}</button>)}
      </div>
      {sub === 'owned' && groups?.length > 0 && (
        <select className="input" style={{ height: 28, width: 150, padding: '0 8px' }} value="" onChange={(e) => onGroup(e.target.value === 'none' ? null : Number(e.target.value))}>
          <option value="" disabled>Metti nel gruppo…</option>
          <option value="none">Senza gruppo</option>
          {groups.map((g: any) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
      )}
      {confirm
        ? <button className="btn danger" onClick={onRemove}>Conferma: rimuovi {n}</button>
        : <button className="btn ghost danger" onClick={() => setConfirm(true)}>Rimuovi</button>}
      <button className="btn ghost" style={{ marginLeft: 'auto' }} onClick={onClear}>Deseleziona</button>
    </div>
  )
}

function Check({ on, mixed, onClick }: { on: boolean; mixed?: boolean; onClick: (e: React.MouseEvent) => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={mixed ? 'mixed' : on} className={`check${on ? ' on' : ''}${mixed ? ' mixed' : ''}`}
      onClick={(e) => { e.stopPropagation(); onClick(e) }}>
      {on && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5"><path d="M5 12l5 5L20 7" /></svg>}
      {mixed && !on && <i />}
    </button>
  )
}

function AllCheck({ rows, sel }: { rows: any[]; sel: Sel }) {
  const addrs = rows.map((r) => r.address)
  const n = addrs.filter((a) => sel.has(a)).length
  return <Check on={!!addrs.length && n === addrs.length} mixed={n > 0 && n < addrs.length} onClick={() => sel.setMany(addrs, n < addrs.length)} />
}

// Sortable header cell.
function Th({ k, sort, setSort, l, children }: { k?: string; sort: Sort; setSort: (s: Sort) => void; l?: boolean; children?: React.ReactNode }) {
  if (!k) return <th className={l ? 'l' : ''}>{children}</th>
  const on = sort.k === k
  return (
    <th className={`sortable${l ? ' l' : ''}${on ? ' on' : ''}`} onClick={() => setSort({ k, d: on ? (sort.d === -1 ? 1 : -1) : k === 'name' ? 1 : -1 })}>
      {children}<span className="arrow">{on ? (sort.d === -1 ? '↓' : '↑') : '↕'}</span>
    </th>
  )
}

function RowMenu({ sub, onMove, onRemove }: { sub: string; onMove: (c: string) => void; onRemove: () => void }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const [confirm, setConfirm] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!pos) return
    const close = () => { setPos(null); setConfirm(false) }
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => { window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close) }
  }, [pos])
  function open(e: React.MouseEvent) {
    e.stopPropagation()
    const r = btn.current!.getBoundingClientRect()
    const h = 44 + TARGETS.length * 30
    setPos({ x: Math.max(8, r.right - 200), y: r.bottom + h > window.innerHeight ? r.top - h - 4 : r.bottom + 4 })
  }
  return (
    <>
      <button ref={btn} className="icon-btn" title="Sposta o rimuovi" onClick={open}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
      </button>
      {pos && (
        <span onClick={(e) => e.stopPropagation()}>
          <div style={{ position: 'fixed', inset: 0, zIndex: 40 }} onClick={() => { setPos(null); setConfirm(false) }} />
          <div className="menu" style={{ position: 'fixed', left: pos.x, top: pos.y, right: 'auto', zIndex: 41, width: 200 }}>
            <div className="faint" style={{ fontSize: 10.5, padding: '6px 9px 3px' }}>Sposta in</div>
            {TARGETS.filter((t) => t.k !== sub).map((t) => (
              <button key={t.k} onClick={() => { setPos(null); onMove(t.k) }}>{t.label}</button>
            ))}
            <div style={{ height: 1, background: 'var(--line)', margin: '4px 2px' }} />
            <button style={{ color: 'var(--sell)' }} onClick={() => (confirm ? (setPos(null), onRemove()) : setConfirm(true))}>
              {confirm ? 'Conferma rimozione' : 'Rimuovi dal tracker'}
            </button>
          </div>
        </span>
      )}
    </>
  )
}

function NameCell({ w, onEdit, color }: { w: any; onEdit: (a: string, p: any) => void; color?: string }) {
  const [editing, setEditing] = useState(false)
  const [v, setV] = useState(w.name ?? '')
  if (editing)
    return (
      <input className="input" autoFocus style={{ height: 24, width: 150 }} value={v} onChange={(e) => setV(e.target.value)}
        onClick={(e) => e.stopPropagation()}
        onBlur={() => { setEditing(false); if (v !== (w.name ?? '')) onEdit(w.address, { name: v }) }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditing(false) }} />
    )
  return (
    <span>
      {w.name && <b style={{ color: color ?? 'var(--text)', marginRight: 6 }}>{w.name}</b>}
      <span className="mono muted">{short(w.address)}</span>
      <CopyBtn text={w.address} />
      <button className="icon-btn" title="Rinomina" onClick={(e) => { e.stopPropagation(); setEditing(true) }}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
      </button>
      {w.auto && <span className="faint" style={{ fontSize: 10.5 }}> · auto</span>}
    </span>
  )
}

// Checkbox + position number, the first two cells of every wallet row.
function Lead({ w, i, sel }: { w: any; i: number; sel: Sel }) {
  return (
    <>
      <td className="l sel"><Check on={sel.has(w.address)} onClick={(e) => sel.toggle(w.address, e)} /></td>
      <td className="idx">{i + 1}</td>
    </>
  )
}

function Owned({ token, wallets, groupExits, groups, sel, sort, setSort, onOrder, onEdit, onMove, onRemove }: any) {
  const [closed, setClosed] = useStored<Record<string, boolean>>('lt.closed', {})
  const sections = useMemo(() => {
    const list = [...(groups ?? []).map((g: any) => ({ ...g })), { id: null, name: 'Senza gruppo', color: '#66666f' }]
    return list.map((g: any) => ({ g, rows: sortRows(wallets.filter((w: any) => (w.group_id ?? null) === g.id), sort) })).filter((s: any) => s.rows.length)
  }, [wallets, groups, sort])
  const ordered = useMemo(() => sections.flatMap((s: any) => (closed[String(s.g.id)] ? [] : s.rows)), [sections, closed])
  useEffect(() => onOrder(ordered.map((w: any) => w.address)), [ordered]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!wallets.length) return <div className="empty">Nessun wallet nostro. Aggiungili per vedere exit, HYPE e trade.</div>
  const th = { sort, setSort }
  let n = 0
  return (
    <table className="table">
      <thead>
        <tr><th className="l sel"><AllCheck rows={wallets} sel={sel} /></th><th className="idx">#</th>
          <Th k="name" l {...th}>Wallet</Th><Th k="pct" {...th}>Quantità</Th><Th k="pct" {...th}>% circ.</Th><Th k="remaining" {...th}>Rimasto</Th>
          <Th k="value_usd" {...th}>A mercato</Th><Th k="exit_native" {...th}>Exit</Th><Th k="native" {...th}>{token.native}</Th><Th k="trades" {...th}>Trade</Th>
          <Th k="last_ts" {...th}>Ultima attività</Th><th>Gruppo</th><th /></tr>
      </thead>
      <tbody>
        {sections.map(({ g, rows }: any) => {
          const key = String(g.id)
          const sum = (f: string) => rows.reduce((a: number, r: any) => a + (r[f] ?? 0), 0)
          return (
            <Fragment key={key}>
              <tr className="group click" onClick={() => setClosed({ ...closed, [key]: !closed[key] })}>
                <td className="l sel"><AllCheck rows={rows} sel={sel} /></td><td />
                <td className="l"><span className="faint">{closed[key] ? '›' : '⌄'}</span> <span className="dot" style={{ background: g.color }} />{g.name} <span className="faint" style={{ fontWeight: 400 }}>{rows.length} wallet</span></td>
                <td>{compact(sum('balance'))}</td><td>{pct(sum('pct'))}</td><td /><td>{usd(sum('value_usd'))}</td>
                <td>{(() => { const ge = groupExits?.[key]; return ge?.exit ? <>{num(ge.exit, 2)} {token.native}<span className="sub2 sell">−{pct(ge.impact, 1)}</span></> : '—' })()}</td>
                <td>{num(sum('native'), 3)}<span className="sub2">{usd(sum('native') * (token.native_usd ?? 0))}</span></td><td>{sum('trades')}</td><td /><td /><td />
              </tr>
              {!closed[key] && rows.map((w: any) => (
                <tr key={w.address} className={sel.has(w.address) ? 'picked' : ''}>
                  <Lead w={w} i={n++} sel={sel} />
                  <td className="l"><NameCell w={w} onEdit={onEdit} color="var(--accent)" /></td>
                  <td>{compact(w.balance)}</td>
                  <td>{pct(w.pct)}</td>
                  <td><span className="bar" style={{ width: 50, marginRight: 6 }}><i style={{ width: `${Math.min(100, w.remaining * 100)}%` }} /></span>{pct(w.remaining, 0)}</td>
                  <td>{usd(w.value_usd)}</td>
                  <td>{w.exit_native ? num(w.exit_native, 3) : '—'}{w.exit_native && w.exit_impact ? <span className="sub2 sell">−{pct(w.exit_impact, 1)}</span> : null}</td>
                  <td>{num(w.native, 4)}<span className="sub2">{usd((w.native ?? 0) * (token.native_usd ?? 0))}</span></td>
                  <td>{w.trades}</td>
                  <td className="muted">{ago(w.last_ts)}</td>
                  <td>
                    <select className="input" style={{ height: 24, width: 120, padding: '0 6px' }} value={w.group_id ?? ''} onChange={(e) => onEdit(w.address, { group_id: e.target.value ? Number(e.target.value) : null })}>
                      <option value="">Senza gruppo</option>
                      {(groups ?? []).map((gg: any) => <option key={gg.id} value={gg.id}>{gg.name}</option>)}
                    </select>
                  </td>
                  <td><RowMenu sub="owned" onMove={(c) => onMove(w.address, c)} onRemove={() => onRemove(w.address)} /></td>
                </tr>
              ))}
            </Fragment>
          )
        })}
      </tbody>
    </table>
  )
}

function Kols({ token, refresh, search, sel, sort, setSort, onOrder, onEdit, onMove, onRemove }: any) {
  const { data } = useApi<any>(`/api/tokens/${token.id}/kols?r=${refresh}`)
  const [open, setOpen] = useState<string | null>(null)
  const t = data?.totals
  const rows = useMemo(
    () => sortRows((data?.kols ?? []).filter((k: any) => !search || k.address.includes(search) || (k.name ?? '').toLowerCase().includes(search)), sort),
    [data, search, sort],
  )
  useEffect(() => onOrder(rows.map((k: any) => k.address)), [rows]) // eslint-disable-line react-hooks/exhaustive-deps
  const STATUS: Record<string, [string, string]> = { holding: ['tiene', 'good'], selling: ['vende', 'warn'], exited: ['uscito', 'bad'] }
  const th = { sort, setSort }
  const amt = (v: number, cls = '') => (v ? <span className={cls}>{compact(v)}</span> : <span className="faint">—</span>)
  return (
    <>
      {t && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', borderBottom: '1px solid var(--line)' }}>
          {[
            ['Inviati ai KOL', compact(t.sent), `${pct(t.sent_pct)} supply · ${usd(t.sent_usd)} all'invio`, ''],
            ['Ancora in mano', compact(t.held), `${usd(t.held_usd)} · KOL e collegati`, ''],
            ['Venduto', usd(t.sold_usd), `${compact(t.sold)} token · KOL e collegati`, 'sell'],
            ['Usciti', `${t.exited} / ${t.count}`, 'meno del 5% rimasto, collegati inclusi', ''],
          ].map(([l, v, h, c], i) => (
            <div key={i} style={{ padding: '14px 16px', borderLeft: i ? '1px solid var(--line)' : 0 }}>
              <div className="faint" style={{ fontSize: 11 }}>{l}</div>
              <div className={`num ${c}`} style={{ fontSize: 20, fontWeight: 650, marginTop: 4 }}>{v}</div>
              <div className="faint" style={{ fontSize: 10.5, marginTop: 3 }}>{h}</div>
            </div>
          ))}
        </div>
      )}
      <table className="table">
        <thead>
          <tr><th className="l sel"><AllCheck rows={rows} sel={sel} /></th><th className="idx">#</th>
            <Th k="name" l {...th}>KOL</Th><Th k="sent" {...th}>Da noi</Th><Th k="sold" {...th}>Venduti</Th>
            <Th k="moved" {...th}>A collegati</Th><Th k="linked_sold" {...th}>Venduti dai collegati</Th><Th k="other_out" {...th}>Altre uscite</Th>
            <Th k="held_total" {...th}>In mano</Th><th className="l">Stato</th><th /></tr>
        </thead>
        <tbody>
          {rows.map((k: any, i: number) => (
            <Fragment key={k.address}>
              <tr className={`click${sel.has(k.address) ? ' picked' : ''}`} onClick={() => setOpen(open === k.address ? null : k.address)}>
                <Lead w={k} i={i} sel={sel} />
                <td className="l"><span className="faint" style={{ marginRight: 6 }}>{open === k.address ? '⌄' : '›'}</span><NameCell w={k} onEdit={onEdit} />
                  <span className="sub2" style={{ paddingLeft: 14 }}>attivo {ago(k.last_ts)}</span></td>
                <td>{compact(k.sent)}<span className="sub2">{pct(k.sent_pct)} · {usd(k.sent_usd)}</span>{k.bought ? <span className="sub2 buy">+{compact(k.bought)} comprati</span> : null}</td>
                <td>{amt(k.sold, 'sell')}{k.sold ? <span className="sub2">{usd(k.sold_usd)}</span> : null}</td>
                <td>{amt(k.moved)}{k.linked ? <span className="sub2">{k.linked} {k.linked === 1 ? 'wallet' : 'wallet'}</span> : null}</td>
                <td>{amt(k.linked_sold, 'sell')}{k.linked_sold ? <span className="sub2">{usd(k.linked_sold_usd)}</span> : null}</td>
                <td title="Uscite verso contratti che non risultano vendite (bridge, LP, router sconosciuti)">{amt(k.other_out + k.linked_other)}</td>
                <td>{compact(k.held_total)}<span className="sub2">{pct(k.remaining, 0)} del massimo{k.linked_balance ? ` · ${compact(k.linked_balance)} nei collegati` : ''}</span>
                  <span className="bar" style={{ width: 70, marginTop: 4 }}><i style={{ width: `${Math.min(100, k.remaining * 100)}%`, background: 'var(--kol)' }} /></span></td>
                <td className="l"><span className={`badge ${STATUS[k.status][1]}`}>{STATUS[k.status][0]}</span>
                  {k.first_sell && <span className="sub2">prima vendita {ago(k.first_sell)}</span>}</td>
                <td><RowMenu sub="kol" onMove={(c) => onMove(k.address, c)} onRemove={() => onRemove(k.address)} /></td>
              </tr>
              {open === k.address && (
                <tr className="expand"><td colSpan={11}>
                  <KolFlow k={k} />
                  <Activity token={token} refresh={refresh} wallet={[k.address, ...k.linked_wallets.map((l: any) => l.address)].join(',')} compactView />
                </td></tr>
              )}
            </Fragment>
          ))}
          {data && !rows.length && <tr><td colSpan={11} className="empty">Nessun KOL. Chi riceve token dai nostri wallet viene aggiunto da solo.</td></tr>}
        </tbody>
      </table>
    </>
  )
}

// Where the tokens of one KOL went: the parts add up to what they received.
function KolFlow({ k }: { k: any }) {
  const total = k.sent + k.bought
  const part = (label: string, v: number, cls: string, sub?: string) => (
    <div className="flow-part">
      <div className="faint" style={{ fontSize: 10.5 }}>{label}</div>
      <div className={`num ${cls}`} style={{ fontWeight: 650 }}>{compact(v)}</div>
      <div className="faint" style={{ fontSize: 10.5 }}>{total ? pct(v / total, 0) : '—'}{sub ? ` · ${sub}` : ''}</div>
    </div>
  )
  return (
    <div style={{ padding: '10px 12px', borderBottom: '1px solid var(--line)' }}>
      <div className="flow">
        {part('Ricevuti', total, '', k.bought ? `${compact(k.sent)} da noi + ${compact(k.bought)} comprati` : 'da noi')}
        <span className="flow-eq">=</span>
        {part('Venduti dal KOL', k.sold, 'sell', usd(k.sold_usd))}
        <span className="flow-eq">+</span>
        {part('Venduti dai collegati', k.linked_sold, 'sell', usd(k.linked_sold_usd))}
        <span className="flow-eq">+</span>
        {part('Altre uscite', k.other_out + k.linked_other, '', 'contratti, non vendite')}
        <span className="flow-eq">+</span>
        {part('In mano', k.held_total, 'kol', k.linked_balance ? `${compact(k.held)} KOL · ${compact(k.linked_balance)} collegati` : 'nel wallet del KOL')}
      </div>
      {k.linked_wallets.length > 0 && (
        <table className="table" style={{ marginTop: 8 }}>
          <thead><tr><th className="l">Collegato</th><th>Ricevuti dal KOL</th><th>Venduti</th><th>Altre uscite</th><th>In mano</th><th>Ultima attività</th></tr></thead>
          <tbody>
            {k.linked_wallets.map((l: any) => (
              <tr key={l.address}>
                <td className="l mono">{l.name && <b className="kol" style={{ marginRight: 6, fontFamily: 'var(--font-sans)' }}>{l.name}</b>}<span className="muted">{short(l.address)}</span><CopyBtn text={l.address} /></td>
                <td>{compact(l.received)}</td>
                <td className={l.sold ? 'sell' : 'faint'}>{l.sold ? <>{compact(l.sold)}<span className="sub2">{usd(l.sold_usd)}</span></> : '—'}</td>
                <td className={l.other_out ? '' : 'faint'}>{l.other_out ? compact(l.other_out) : '—'}</td>
                <td>{compact(l.held)}</td>
                <td className="muted">{ago(l.last_ts)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

function Plain({ token, wallets, linked, all, sub, sel, sort, setSort, onOrder, onEdit, onMove, onRemove }: any) {
  const nameOf = (a: string) => all.find((w: any) => w.address === a)?.name
  const rows = useMemo(() => sortRows(wallets, sort), [wallets, sort])
  useEffect(() => onOrder(rows.map((w: any) => w.address)), [rows]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!wallets.length) return <div className="empty">{linked ? 'Nessun wallet collegato. Chi riceve token da un KOL compare qui da solo.' : 'Nessun wallet sorvegliato.'}</div>
  const th = { sort, setSort }
  return (
    <table className="table">
      <thead>
        <tr><th className="l sel"><AllCheck rows={rows} sel={sel} /></th><th className="idx">#</th>
          <Th k="name" l {...th}>Wallet</Th>{linked && <th className="l">KOL</th>}<Th k="pct" {...th}>Quantità</Th><Th k="pct" {...th}>% circolante</Th>
          <Th k="remaining" {...th}>Rimasto del massimo</Th><Th k="value_usd" {...th}>A mercato</Th><Th k="received" {...th}>Ricevuti</Th><Th k="sent" {...th}>Usciti</Th>
          <Th k="trades" {...th}>Trade</Th><Th k="last_ts" {...th}>Ultima attività</Th><th className="l">Note</th><th /></tr>
      </thead>
      <tbody>
        {rows.map((w: any, i: number) => (
          <tr key={w.address} className={sel.has(w.address) ? 'picked' : ''}>
            <Lead w={w} i={i} sel={sel} />
            <td className="l"><NameCell w={w} onEdit={onEdit} color={linked ? 'var(--kol)' : 'var(--info)'} /></td>
            {linked && <td className="l"><span className="kol">{nameOf(w.linked_to) ?? short(w.linked_to)}</span>{w.auto && <span className="faint"> · auto</span>}</td>}
            <td>{compact(w.balance)}</td>
            <td>{pct(w.pct)}</td>
            <td>{pct(w.remaining, 0)} <span className="bar" style={{ width: 50, marginLeft: 6 }}><i style={{ width: `${Math.min(100, w.remaining * 100)}%`, background: linked ? 'var(--kol)' : 'var(--accent)' }} /></span></td>
            <td>{usd(w.value_usd)}</td>
            <td>{compact(w.received)}</td>
            <td>{compact(w.sent)}</td>
            <td className="faint">{w.trades}</td>
            <td className="muted">{ago(w.last_ts)}</td>
            <td className="l faint" style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis' }}>{w.notes}</td>
            <td><RowMenu sub={sub} onMove={(c) => onMove(w.address, c)} onRemove={() => onRemove(w.address)} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function AddWallets({ token, category, onClose, onDone }: any) {
  const [cat, setCat] = useState(category)
  const [addresses, setAddresses] = useState('')
  const [name, setName] = useState('')
  const [group, setGroup] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const n = (addresses.match(/0x[0-9a-fA-F]{40}/g) ?? []).length
  async function submit() {
    try {
      await api(`/api/tokens/${token.id}/wallets`, 'POST', { addresses, category: cat, name: name || undefined, group_id: group ? Number(group) : undefined })
      onDone()
    } catch (e: any) { setErr(e.message) }
  }
  return (
    <Modal title="Aggiungi wallet" subtitle="Incolla uno o più indirizzi, uno per riga." onClose={onClose}
      footer={<><button className="btn ghost" onClick={onClose}>Annulla</button><button className="btn primary" disabled={!n} onClick={submit}>Aggiungi {n > 1 ? n : ''}</button></>}>
      <div className="seg">
        {SUBS.filter((s) => s.k !== 'linked').map((s) => <button key={s.k} className={cat === s.k ? 'on' : ''} onClick={() => setCat(s.k)}>{s.label}</button>)}
      </div>
      <div className="field"><label>Indirizzi</label><textarea className="input mono" rows={5} placeholder="0x…" value={addresses} onChange={(e) => setAddresses(e.target.value)} /></div>
      {n <= 1 && <div className="field"><label>Nome (facoltativo)</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>}
      {cat === 'owned' && token.groups?.length > 0 && (
        <div className="field"><label>Gruppo</label>
          <select className="input" value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">Senza gruppo</option>
            {token.groups.map((g: any) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </div>
      )}
      {err && <div className="err">{err}</div>}
    </Modal>
  )
}

const COLORS = ['#7fb4ff', '#f3a63b', '#34d399', '#c4a1ff', '#fb6a74', '#e58cff']

function Groups({ token, onClose, onDone }: any) {
  const [name, setName] = useState('')
  const [color, setColor] = useState(COLORS[0])
  const [list, setList] = useState<any[]>(token.groups ?? [])
  async function add() {
    if (!name) return
    const g = await api(`/api/tokens/${token.id}/groups`, 'POST', { name, color })
    setList([...list, g]); setName(''); onDone()
  }
  async function del(id: number) {
    await api(`/api/tokens/${token.id}/groups/${id}`, 'DELETE')
    setList(list.filter((g) => g.id !== id)); onDone()
  }
  return (
    <Modal title="Gruppi dei nostri wallet" subtitle="Raggruppa i wallet per vedere exit e saldo di ogni gruppo." onClose={onClose}
      footer={<button className="btn" onClick={onClose}>Chiudi</button>}>
      {list.map((g) => (
        <div key={g.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="dot" style={{ background: g.color }} /><span style={{ flex: 1 }}>{g.name}</span>
          <button className="btn ghost danger" onClick={() => del(g.id)}>Elimina</button>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 6 }}>
        <input className="input" placeholder="Nuovo gruppo" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          {COLORS.map((c) => <button key={c} onClick={() => setColor(c)} style={{ width: 16, height: 16, borderRadius: 5, background: c, border: color === c ? '2px solid var(--text)' : '0', cursor: 'pointer' }} />)}
        </div>
        <button className="btn primary" onClick={add}>Crea</button>
      </div>
    </Modal>
  )
}
