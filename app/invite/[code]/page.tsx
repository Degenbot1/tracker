import { redirect } from 'next/navigation'

// Invites are no longer needed: access is by link (see lib/auth.ts).
export default function Page() {
  redirect('/')
}
