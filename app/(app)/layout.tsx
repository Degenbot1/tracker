import { currentUser } from '@/lib/auth.ts'
import Shell from '@/components/Shell.tsx'

export const dynamic = 'force-dynamic'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await currentUser()
  if (!u)
    return (
      <div className="auth" style={{ display: 'grid', placeItems: 'center', minHeight: '100vh', padding: 16 }}>
        <div className="panel box" style={{ maxWidth: 360, padding: 24, textAlign: 'center' }}>
          <div style={{ fontWeight: 650, fontSize: 16, marginBottom: 6 }}>Launch Tracker</div>
          <div className="muted" style={{ fontSize: 13 }}>Per entrare serve il link di accesso del team.</div>
        </div>
      </div>
    )
  return <Shell user={{ id: u.id, name: u.name, role: u.role, guest: !!u.guest, team: process.env.TEAM_NAME || 'Team' }}>{children}</Shell>
}
