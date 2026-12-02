import { cookies } from 'next/headers'
import { LINK_COOKIE, keyMatches } from '@/lib/auth.ts'

export const dynamic = 'force-dynamic'

// Entry link: /k/<ACCESS_KEY> remembers the key in this browser for a year, then opens the dashboard.
export async function GET(req: Request, ctx: { params: Promise<{ key: string }> }) {
  const { key } = await ctx.params
  const home = new URL('/', req.url)
  if (!keyMatches(key)) return new Response('Link non valido', { status: 404 })
  const jar = await cookies()
  jar.set(LINK_COOKIE, key, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 365 * 86400 })
  return Response.redirect(home, 303)
}
