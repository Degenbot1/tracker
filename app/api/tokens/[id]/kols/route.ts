import { q } from '@/lib/db.ts'
import { requireUser } from '@/lib/auth.ts'
import { tokenRow, supply, priceNow, nativeUsd } from '@/lib/queries.ts'
import { chain, ZERO } from '@/lib/chains.ts'

export const dynamic = 'force-dynamic'

// KOL view, as a flow that adds up: what we sent (plus what they bought) went to sales, to linked
// wallets (EOAs they sent to), or out to other contracts; the rest is still held. Linked wallets get
// the same split, so a KOL that sold through a second wallet shows as sold, not as moved.
export async function GET(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const u = await requireUser()
  if (u instanceof Response) return u
  const t = await tokenRow(Number((await ctx.params).id))
  if (!t) return Response.json({ error: 'Token non trovato' }, { status: 404 })
  const nUsd = await nativeUsd(t.chain_id)
  const p = await priceNow(t, nUsd)
  const sup = await supply(t.id, t.chain_id, t.total_supply)
  const special = (await q<any>('select manager as a from pools where token_id=$1 union select hooks from pools where token_id=$1', [t.id])).map((r) => r.a)
  const skip = [ZERO, ...chain(t.chain_id).burnAddresses, ...special]

  const kols = await q<any>(
    `with k as (select address, name, color, notes, auto, added_at from wallets where token_id=$1 and category='kol' and not hidden),
     sent as (
       select f."to" as kol, sum(f.amount) as amount, min(f.ts) as first_ts,
              sum(f.amount * coalesce((select tr.price_usd from trades tr where tr.token_id=f.token_id and tr.pool_id=$3 and tr.ts <= f.ts order by tr.ts desc limit 1), 0)) as usd_raw
       from transfers f join wallets o on o.token_id=f.token_id and o.address=f."from" and o.category='owned' and not o.hidden
       where f.token_id=$1 and f."to" in (select address from k) group by 1),
     sold as (select wallet, sum(token_amount) as amount, coalesce(sum(value_usd),0) as usd, min(ts) as first_sell
              from trades where token_id=$1 and side='sell' and wallet in (select address from k) group by 1),
     bought as (select wallet, sum(token_amount) as amount from trades where token_id=$1 and side='buy' and wallet in (select address from k) group by 1),
     moved as (select f."from" as kol, sum(f.amount) as amount from transfers f
               join addresses a on a.chain_id=$4 and a.address=f."to" and a.kind in ('eoa','delegated')
               where f.token_id=$1 and f."from" in (select address from k) and not (f."to" = any($2)) group by 1),
     linked as (select w.linked_to as kol, count(*) as n, coalesce(sum(b.balance),0) as balance,
                  coalesce(sum(b.received),0) as received, coalesce(sum(b.sent),0) as sent
                from wallets w left join balances b on b.token_id=w.token_id and b.address=w.address
                where w.token_id=$1 and w.category='linked' and not w.hidden group by 1),
     lsold as (select w.linked_to as kol, sum(tr.token_amount) as amount, coalesce(sum(tr.value_usd),0) as usd
               from trades tr join wallets w on w.token_id=tr.token_id and w.address=tr.wallet and w.category='linked' and not w.hidden
               where tr.token_id=$1 and tr.side='sell' group by 1),
     lbought as (select w.linked_to as kol, sum(tr.token_amount) as amount
               from trades tr join wallets w on w.token_id=tr.token_id and w.address=tr.wallet and w.category='linked' and not w.hidden
               where tr.token_id=$1 and tr.side='buy' group by 1)
     select k.*, b.balance, b.peak, b.received, b.sent as out_total, b.last_ts,
            s.amount as sent, s.usd_raw as sent_usd_raw, s.first_ts, so.amount as sold, so.usd as sold_usd, so.first_sell,
            bo.amount as bought, m.amount as moved, l.n as linked_n, l.balance as linked_balance, l.sent as linked_out,
            ls.amount as linked_sold, ls.usd as linked_sold_usd, lb.amount as linked_bought
     from k left join balances b on b.token_id=$1 and b.address=k.address
     left join sent s on s.kol=k.address left join sold so on so.wallet=k.address left join bought bo on bo.wallet=k.address
     left join moved m on m.kol=k.address left join linked l on l.kol=k.address left join lsold ls on ls.kol=k.address left join lbought lb on lb.kol=k.address
     order by s.amount desc nulls last`,
    [t.id, skip, t.ref_pool_id, t.chain_id])

  const dec = 10 ** t.decimals
  const minted = Number(sup.minted) / dec || Number(sup.total) / dec
  // Linked wallets of every KOL, for the expanded row.
  const linkedRows = await q<any>(
    `select w.address, w.name, w.linked_to, b.balance, b.received, b.sent, b.last_ts,
            (select sum(token_amount) from trades tr where tr.token_id=w.token_id and tr.wallet=w.address and tr.side='sell') as sold,
            (select coalesce(sum(value_usd),0) from trades tr where tr.token_id=w.token_id and tr.wallet=w.address and tr.side='sell') as sold_usd
     from wallets w left join balances b on b.token_id=w.token_id and b.address=w.address
     where w.token_id=$1 and w.category='linked' and not w.hidden order by b.received desc nulls last`, [t.id])
  const pos = (x: number) => (x > 0 ? x : 0)
  const rows = kols.map((k) => {
    const n = (v: any) => Number(v ?? 0) / dec
    const bal = n(k.balance)
    const sent = n(k.sent)
    const bought = n(k.bought) + n(k.linked_bought) // bought by the KOL or by its linked wallets
    const sold = n(k.sold)
    const moved = n(k.moved)
    const linkedBal = n(k.linked_balance)
    const linkedSold = n(k.linked_sold)
    const heldTotal = bal + linkedBal
    // Base for "how much is left": the most they ever had, at least what we sent plus what they bought.
    const base = Math.max(n(k.peak), sent + bought, heldTotal)
    const remaining = base > 0 ? heldTotal / base : 0
    const otherOut = pos(n(k.out_total) - moved - sold)
    const linkedOther = pos(n(k.linked_out) - linkedSold)
    const status = base > 0 && remaining < 0.05 ? 'exited' : sold > 0 || linkedSold > 0 || otherOut > 0 ? 'selling' : 'holding'
    return {
      address: k.address, name: k.name, color: k.color, notes: k.notes, auto: k.auto,
      sent, sent_pct: minted ? sent / minted : 0, sent_usd: n(k.sent_usd_raw),
      held: bal, held_total: heldTotal, peak: base, remaining, held_usd: p.usd != null ? heldTotal * p.usd : null,
      sold, sold_usd: Number(k.sold_usd ?? 0), bought,
      moved, other_out: otherOut, linked: Number(k.linked_n ?? 0), linked_balance: linkedBal,
      linked_sold: linkedSold, linked_sold_usd: Number(k.linked_sold_usd ?? 0), linked_other: linkedOther,
      sold_all: sold + linkedSold, sold_all_usd: Number(k.sold_usd ?? 0) + Number(k.linked_sold_usd ?? 0),
      linked_wallets: linkedRows.filter((l) => l.linked_to === k.address).map((l) => ({
        address: l.address, name: l.name, received: n(l.received), held: n(l.balance), sold: n(l.sold), sold_usd: Number(l.sold_usd ?? 0),
        other_out: pos(n(l.sent) - n(l.sold)), last_ts: l.last_ts,
      })),
      status, first_sell: k.first_sell, last_ts: k.last_ts,
    }
  })
  const sent = rows.reduce((a, r) => a + r.sent, 0)
  const held = rows.reduce((a, r) => a + r.held_total, 0)
  return Response.json({
    kols: rows,
    totals: {
      sent, sent_pct: minted ? sent / minted : 0, sent_usd: rows.reduce((a, r) => a + r.sent_usd, 0),
      held, held_usd: p.usd != null ? held * p.usd : null,
      sold: rows.reduce((a, r) => a + r.sold_all, 0),
      sold_usd: rows.reduce((a, r) => a + r.sold_all_usd, 0),
      exited: rows.filter((r) => r.status === 'exited').length, count: rows.length,
    },
  })
}
