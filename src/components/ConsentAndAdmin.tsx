import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';

const consentKey = 'studio-booking:essential-storage-notice:v1';

export function CookieNotice() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    try { setVisible(window.localStorage.getItem(consentKey) !== 'seen'); }
    catch { setVisible(true); }
  }, []);
  function dismiss() {
    try { window.localStorage.setItem(consentKey, 'seen'); } catch { /* storage may be blocked */ }
    setVisible(false);
  }
  if (!visible) return null;
  return (
    <aside className="cookie-notice" aria-label="Информация о хранилище браузера">
      <div><Text display="block" weight="semibold">Небольшое техническое уведомление</Text>
        <Text display="block" color="secondary">Мы сохраняем токен записи на этом устройстве, чтобы показать её в личном кабинете. Рекламные cookie и аналитика не подключены.</Text></div>
      <div className="cookie-actions"><Link to="/legal/cookies">Подробнее</Link><Button label="Понятно" variant="primary" onClick={dismiss} /></div>
    </aside>
  );
}

export function AdminPage() {
  const { slug = '' } = useParams();
  return (
    <main className="admin-gate">
      <Link className="back-link" to={`/s/${slug}/`}>← К странице студии</Link>
      <div className="admin-lock" aria-hidden="true">⌑</div>
      <Text display="block" color="secondary">ПАНЕЛЬ УПРАВЛЕНИЯ</Text>
      <Heading level={1}>Вход владельца</Heading>
      <Text display="block" color="secondary">Панель администратора нельзя безопасно открыть без серверной аутентификации и проверки роли владельца. В текущем проекте управление доступом для владельцев ещё не настроено.</Text>
      <div className="admin-checklist">
        <Text display="block">Для включения нужны: подтверждённый вход Supabase Auth, назначение роли владельца, проверка членства на сервере и журналирование важных действий.</Text>
      </div>
      <Text display="block" color="secondary">Не размещайте секретный ключ Supabase или пароль администратора в браузере или переменных с префиксом VITE_.</Text>
    </main>
  );
}
