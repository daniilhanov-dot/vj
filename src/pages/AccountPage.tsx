import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { ApiError, type Booking } from '../lib/api';
import { api } from '../lib/client';
import { createBookingStore } from '../lib/my-bookings';
import { getClientProfile, resizeAvatar, saveClientProfile } from '../lib/client-profile';
import { formatPrice } from '../lib/money';
import { formatWhen } from '../lib/time';
import './studio.css';

function getStore() {
  try { return createBookingStore(window.localStorage); } catch { return createBookingStore({ getItem: () => null, setItem: () => {}, removeItem: () => {} }); }
}

const bookingStore = getStore();
type Result = { id: string; token: string; booking?: Booking; error?: string };

export function AccountPage() {
  const { slug = '' } = useParams();
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [profile, setProfile] = useState(getClientProfile);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const saved = useMemo(() => bookingStore.list(slug), [slug, refresh]);

  useEffect(() => {
    saveClientProfile(profile);
  }, [profile]);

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
    try { await api.cancel(item.token); setRefresh((value) => value + 1); }
    catch (error) { window.alert(error instanceof ApiError ? error.message : 'Не удалось отменить запись.'); }
    finally { setBusy(null); }
  }

  async function chooseAvatar(file?: File) {
    if (!file) return;
    setAvatarBusy(true);
    setAvatarError('');
    try {
      const avatar = await resizeAvatar(file);
      setProfile((current) => ({ ...current, avatar }));
    } catch (error) {
      setAvatarError(error instanceof Error ? error.message : 'Не удалось загрузить фото');
    } finally {
      setAvatarBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  const initials = (profile.name || 'Профиль').trim().split(/\s+/).slice(0, 2).map((word) => word[0]?.toUpperCase()).join('');

  return (
    <main className="account-page">
      <div className="account-aurora" />
      <header className="account-header glass-panel">
        <Link className="back-link glass-button" to={`/s/${slug}/`}><span aria-hidden="true">←</span> К студии</Link>
        <Link className="account-mark glass-button" to={`/s/${slug}/account`} aria-label="Личный кабинет">ЛК</Link>
      </header>

      <section className="profile-hero glass-panel">
        <button type="button" className="profile-avatar" onClick={() => fileRef.current?.click()} aria-label="Выбрать фото профиля">
          {profile.avatar ? <img src={profile.avatar} alt="Фото профиля" /> : <span>{initials}</span>}
          <b aria-hidden="true">＋</b>
        </button>
        <input ref={fileRef} className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => chooseAvatar(event.target.files?.[0])} />
        <div className="profile-copy">
          <Text display="block" color="secondary">ЛИЧНЫЙ КАБИНЕТ</Text>
          <Heading level={1}>{profile.name || 'Добро пожаловать'}</Heading>
          <Text display="block" color="secondary">Данные сохраняются только на этом устройстве.</Text>
        </div>
        {avatarBusy && <Text display="block" color="secondary">Обработка фото…</Text>}
        {avatarError && <Text display="block" color="error" role="alert">{avatarError}</Text>}
      </section>

      <section className="profile-grid">
        <form className="profile-card glass-panel" onSubmit={(event) => { event.preventDefault(); saveClientProfile(profile); }}>
          <div className="card-heading"><div><Text display="block" color="secondary">МОЙ ПРОФИЛЬ</Text><Heading level={2}>Контакты</Heading></div><span>01</span></div>
          <label><span>Имя</span><input value={profile.name} onChange={(event) => setProfile({ ...profile, name: event.target.value })} autoComplete="name" maxLength={80} placeholder="Как к вам обращаться" /></label>
          <label><span>Телефон</span><input value={profile.phone} onChange={(event) => setProfile({ ...profile, phone: event.target.value })} autoComplete="tel" type="tel" maxLength={20} placeholder="+7 999 000-00-00" /></label>
          <label><span>Автомобиль</span><input value={profile.car} onChange={(event) => setProfile({ ...profile, car: event.target.value })} maxLength={80} placeholder="Марка, модель и номер" /></label>
          <Button label="Сохранить данные" type="submit" variant="primary" size="lg" />
        </form>

        <aside className="profile-balance glass-panel">
          <Text display="block" color="secondary">BALANCE</Text>
          <Heading level={2}>0 ₽</Heading>
          <Text display="block" color="secondary">Пополнение и оплата услуг будут доступны после подключения платёжного провайдера.</Text>
          <Button label="Пополнить" type="button" variant="secondary" size="lg" isDisabled />
        </aside>
      </section>

      <section className="bookings-section">
        <div className="section-heading">
          <div><Text display="block" color="secondary">МОИ ПЕРЕДВИЖЕНИЯ</Text><Heading level={2}>Записи</Heading></div>
          <Link className="glass-button compact" to={`/s/${slug}/`}>Новая запись</Link>
        </div>
        {saved.length === 0 ? (
          <section className="account-empty glass-panel">
            <span className="empty-icon">✦</span><Heading level={2}>Пока здесь пусто</Heading>
            <Text display="block" color="secondary">Оформите запись в студию — она появится в этом разделе.</Text>
            <Link className="glass-button primary" to={`/s/${slug}/`}>Выбрать услугу</Link>
          </section>
        ) : query.isPending ? <Text display="block">Загружаем записи…</Text> : query.isError ? (
          <div className="inline-error glass-panel"><Text color="error">Не удалось загрузить записи.</Text><Button label="Повторить" onClick={() => query.refetch()} /></div>
        ) : (
          <div className="account-bookings">
            {query.data?.map((item) => item.booking ? (
              <article className="account-booking glass-panel" key={item.id}>
                <div className="booking-card-top"><span className={`status-dot status-${item.booking.status}`} /><Text>{item.booking.status === 'cancelled' ? 'Отменена' : item.booking.status === 'done' ? 'Завершена' : item.booking.status === 'arrived' ? 'Клиент прибыл' : 'Подтверждена'}</Text></div>
                <Heading level={2}>{item.booking.service_name}</Heading>
                <Text display="block" color="secondary">{formatWhen(item.booking.starts_at, item.booking.timezone ?? 'Europe/Moscow')}</Text>
                <div className="booking-card-bottom"><Text weight="semibold">{formatPrice(item.booking.price_cents)}</Text><Text color="secondary">№ {item.booking.id.slice(0, 8).toUpperCase()}</Text></div>
                {item.booking.status === 'booked' && item.booking.can_cancel && <Button label="Отменить запись" variant="destructive" isLoading={busy === item.id} isDisabled={Boolean(busy)} onClick={() => cancel(item)} />}
              </article>
            ) : (
              <article className="account-booking glass-panel" key={item.id}><Heading level={2}>Запись недоступна</Heading><Text display="block" color="secondary">{item.error}</Text><Button label="Убрать из списка" variant="ghost" onClick={() => { bookingStore.remove(slug, item.id); setRefresh((v) => v + 1); }} /></article>
            ))}
          </div>
        )}
      </section>

      <footer className="account-legal-links glass-panel"><Link to="/legal/terms">Условия</Link><Link to="/legal/privacy">Персональные данные</Link><Link to="/legal/cookies">Cookie</Link></footer>
    </main>
  );
}
