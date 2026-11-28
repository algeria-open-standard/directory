import { Route, Routes } from 'react-router-dom'

import AdminLayout, { AdminJournal, AdminOrganisation, AdminOrganisations, AdminSignIn } from './admin/Admin'
import { Confirm, Password, SignIn, SignUp } from './auth/Auth'
import { ButtonLink } from './design/ui'
import { useI18n } from './lib/i18n'
import { DirectoryList, DirectoryOrganisation } from './site/Directory'
import Home from './site/Home'
import Shell from './site/Shell'
import Share from './site/Share'
import Signer from './site/Signer'
import Verify from './site/Verify'
import { KeysPage, SecurityPage } from './space/Keys'
import SpaceLayout, { OrganisationPage, Overview } from './space/Space'

function Lost() {
  const { t } = useI18n()
  return (
    <div className="wrap grid place-items-center py-32 text-center">
      <p className="mono text-sm text-ink-3">404</p>
      <h1 className="mt-3 text-5xl">{t('lost.title')}</h1>
      <p className="mt-4 text-ink-2">{t('lost.text')}</p>
      <ButtonLink to="/" className="mt-8">
        {t('brand.home')}
      </ButtonLink>
    </div>
  )
}

export default function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<Home />} />
        <Route path="directory" element={<DirectoryList />} />
        <Route path="directory/:id" element={<DirectoryOrganisation />} />
        <Route path="verify" element={<Verify />} />
        <Route path="share" element={<Share />} />
        <Route path="signer" element={<Signer />} />
        <Route path="*" element={<Lost />} />
      </Route>
      <Route path="sign-in" element={<SignIn />} />
      <Route path="sign-up" element={<SignUp />} />
      <Route path="confirm" element={<Confirm />} />
      <Route path="password" element={<Password />} />
      <Route path="account" element={<SpaceLayout />}>
        <Route index element={<Overview />} />
        <Route path="organisation" element={<OrganisationPage />} />
        <Route path="keys" element={<KeysPage />} />
        <Route path="security" element={<SecurityPage />} />
      </Route>
      <Route path="admin/sign-in" element={<AdminSignIn />} />
      <Route path="admin" element={<AdminLayout />}>
        <Route index element={<AdminOrganisations />} />
        <Route path="organisations/:id" element={<AdminOrganisation />} />
        <Route path="journal" element={<AdminJournal />} />
      </Route>
    </Routes>
  )
}
