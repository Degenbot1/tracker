export const dynamic = 'force-dynamic'

// Railway healthcheck: the web process is up.
export function GET() {
  return Response.json({ ok: true })
}
