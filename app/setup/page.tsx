import { redirect } from 'next/navigation'

// Login removed: access is by link (see lib/auth.ts).
export default function Page() {
  redirect('/')
}
