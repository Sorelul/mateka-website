/**
 * Contul meu: pentru orice coleg care poate intra. Numele (îl schimbă singur), parola (prin Better Auth)
 * și ce poate face, în cuvinte. Emailul și drepturile le schimbă un administrator, la Echipa.
 */
import { formatDate } from '@mateka/core/format'
import { rightsInWords, roleLabel } from '@mateka/core/forms/team'
import { getMyAccount } from '@mateka/core/services/account'
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { requireActor, serviceContext } from '@/lib/session'

import { NameForm } from './name-form'
import { PasswordForm } from './password-form'

export const metadata: Metadata = { title: 'Contul meu' }

export default async function MyAccountPage() {
  await requireActor()
  const result = await getMyAccount(await serviceContext())
  if (!result.ok) redirect('/login')
  const account = result.data
  const rights = rightsInWords(account, { you: true })

  return (
    <>
      <PageHeader title="Contul meu" description={`Intri cu ${account.email}. Cont făcut pe ${formatDate(account.createdAt)}.`} />

      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        <div className="flex flex-col gap-5">
          <NameForm key={account.version} name={account.name} email={account.email} version={account.version} />
          <PasswordForm hasPassword={account.hasPassword} />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Ce poți face în admin</CardTitle>
            <CardDescription>
              {account.isAdmin
                ? 'Ești administrator.'
                : `În firmă: ${roleLabel(account)}. Dacă îți trebuie mai mult, cere-i unui administrator.`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {rights.length === 0 ? (
              <p className="text-base text-text-2">Încă nu poți vedea nicio parte a adminului.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-line">
                {rights.map((line) => (
                  <li key={line.module} className="flex flex-wrap gap-x-2 py-3 text-base first:pt-0 last:pb-0">
                    {line.module === 'tot' ? (
                      <span>{line.text}</span>
                    ) : (
                      <>
                        <span className="font-semibold">{line.label}:</span>
                        <span className="text-text-2">{line.text}</span>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  )
}
