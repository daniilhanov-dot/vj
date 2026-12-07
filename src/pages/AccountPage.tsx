import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { ApiError, type Booking } from '../lib/api';
import { api } from '../lib/client';
import { createBookingStore } from '../lib/my-bookings';
import { formatPrice } from '../lib/money';
import { formatWhen } from '../lib/time';

function getStore() {
  try { return createBookingStore(window.localStorage); } catch { return createBookingStore({ getItem: () => null, setItem: () => {}, removeItem: () => {} }); }
}

const bookingStore = getStore();

type Result = { id: string; token: string; booking?: Booking; error?: string };

export function AccountPage() {
  const { slug = '' } = useParams();
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const saved = useMemo(() => bookingStore.list(slug), [slug, refresh]);
  const query = useQuery({
    queryKey: ['account-bookings', slug, refresh],
    enabled: saved.length > 0,
    queryFn: async (): Promise<Result[]> => Promise.all(saved.map(async (item) => {
      try { return { id: item.id, token: item.token, booking: await api.myBooking(item.token) }; }
      catch (error) {
        return { id: item.id, token: item.token, error: error instanceof ApiError && error.status === 404 ? 'Запись не найдена или токен недоступен.' : 'Не удалось загрузить запись.' };
      }
    })),
  });

  async function cancel(item: Result) {
    setBusy(item.id);
    try {
      await api.cancel(item.token);
      setRefresh((value) => value + 1);
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'Не удалось отменить запись.';
      window.alert(message);
    } finally { setBusy(null); }
  }

  return (
    <main className="account-page">
      <header className="account-header">
        <Link className="back-link" to={`/s/${slug}/`}>← К студии</Link>
        <span className="account-mark">ЛК</span>
      </header>
      <section className="account-intro">
        <Text display="block" color="secondary">ЛИЧНЫЙ КАБИНЕТ</Text>
        <Heading level={1}>Ваши записи</Heading>
        <Text display="block" color="secondary">Записи доступны на этом устройстве. Для просмотра с другого устройства понадобится вход по телефону или email — он пока не подключён.</Text>
      </section>
      {saved.length === 0 ? (
        <section className="account-empty">
          <span className="empty-icon">✦</span>
          <Heading level={2}>Пока здесь пусто</Heading>
          <Text display="block" color="secondary">Оформите запись в студию — она появится в этом разделе.</Text>
          <Button label="Выбрать услугу" variant="primary" onClick={() => window.location.assign(`/s/${slug}/`)} />
        </section>
      ) : query.isPending ? (
        <Text display="block">Загружаем записи…</Text>
      ) : query.isError ? (
        <div className="inline-error"><Text color="error">Не удалось загрузить записи.</Text><Button label="Повторить" onClick={() => query.refetch()} /></div>
      ) : (
        <section className="account-bookings" aria-label="Список записей">
          {query.data?.map((item) => item.booking ? (
            <article className="account-booking" key={item.id}>
              <div className="booking-card-top"><span className={`status-dot status-${item.booking.status}`} />
                <Text>{item.booking.status === 'cancelled' ? 'Отменена' : item.booking.status === 'done' ? 'Завершена' : item.booking.status === 'arrived' ? 'Клиент прибыл' : 'Подтверждена'}</Text>
              </div>
              <Heading level={2}>{item.booking.service_name}</Heading>
              <Text display="block" color="secondary">{formatWhen(item.booking.starts_at, item.booking.timezone ?? 'Europe/Moscow')}</Text>
              <div className="booking-card-bottom">
                <Text weight="semibold">{formatPrice(item.booking.price_cents)}</Text>
                <Text color="secondary">№ {item.booking.id.slice(0, 8).toUpperCase()}</Text>
              </div>
              {item.booking.status === 'booked' && item.booking.can_cancel && (
                <Button label="Отменить запись" variant="destructive" isLoading={busy === item.id} isDisabled={Boolean(busy)} onClick={() => cancel(item)} />
              )}
              {item.booking.status === 'booked' && item.booking.can_cancel === false && <Text display="block" color="secondary">Для отмены свяжитесь со студией.</Text>}
            </article>
          ) : (
            <article className="account-booking account-booking-error" key={item.id}>
              <Heading level={2}>Запись недоступна</Heading><Text display="block" color="secondary">{item.error}</Text>
              <Button label="Убрать из списка" variant="ghost" onClick={() => { bookingStore.remove(slug, item.id); setRefresh((v) => v + 1); }} />
            </article>
          ))}
        </section>
      )}
      <section className="account-balance">
        <div><Text display="block" color="secondary">БАЛАНС</Text><Heading level={2}>Оплата в приложении скоро</Heading></div>
        <Text display="block" color="secondary">Пополнение и оплата с баланса появятся после подключения платёжного провайдера и серверного учёта средств. Сейчас оплата через сайт недоступна.</Text>
        <Button label="Пополнение пока недоступно" variant="secondary" isDisabled />
      </section>
      <footer className="account-legal-links">
        <Link to="/legal/terms">Условия использования</Link><Link to="/legal/privacy">Персональные данные</Link><Link to="/legal/cookies">Cookie и хранилище</Link>
      </footer>
    </main>
  );
}
