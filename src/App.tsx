import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { Route, Routes, useLocation } from 'react-router-dom';
import { StudioPage } from './pages/StudioPage';
import { AccountPage } from './pages/AccountPage';
import { LegalPage } from './pages/LegalPage';
import { AdminPage, CookieNotice } from './components/ConsentAndAdmin';

function NotFound() {
  return <main className="studio-error"><Heading level={1}>Страница не найдена</Heading><Text display="block">Откройте ссылку студии, например /s/graphite/</Text></main>;
}

function LegalRoute({ path }: { path: '/legal/terms' | '/legal/privacy' | '/legal/cookies' }) {
  return <LegalPage path={path} />;
}

export function App() {
  const location = useLocation();
  const isLegal = location.pathname.startsWith('/legal/');
  return <>
    <Routes>
      <Route path="/s/:slug/account" element={<AccountPage />} />
      <Route path="/s/:slug/admin" element={<AdminPage />} />
      <Route path="/s/:slug/*" element={<StudioPage />} />
      <Route path="/legal/terms" element={<LegalRoute path="/legal/terms" />} />
      <Route path="/legal/privacy" element={<LegalRoute path="/legal/privacy" />} />
      <Route path="/legal/cookies" element={<LegalRoute path="/legal/cookies" />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
    {!isLegal && <CookieNotice />}
  </>;
}
