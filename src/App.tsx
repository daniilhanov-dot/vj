import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { Route, Routes } from 'react-router-dom';
import { StudioPage } from './pages/StudioPage';

function NotFound() {
  return (
    <>
      <Heading level={1}>Страница не найдена</Heading>
      <Text display="block">Откройте ссылку студии, например /s/graphite/</Text>
    </>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/s/:slug/*" element={<StudioPage />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
