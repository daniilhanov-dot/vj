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
import './liquid-glass.css';

function getStore() {
  try { return createBookingStore(window.localStorage); }
  catch { return createBookingStore({ getItem: () => null, setItem: () => {}, removeItem: () => {} }); }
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
  const [savedNotice, setSavedNotice] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const saved = useMemo(() => bookingStore.list(slug), [slug, refresh]);

  useEffect(() => {
    saveClientProfile(profile);
    window.dispatchEvent(new Event('client-profile-updated'));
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
    try { setProfile((current) => ({ ...current, avatar: await resizeAvatar(file) })); }
    catch (error) { setAvatarError(error instanceof Error ? error.message : 'Не удалось загрузить фото'); }
    finally { setAvatarBusy(false); if (fileRef.current) fileRef.current.value = ''; }
  }

  const initials = (profile.name || 'ЛК').trim().split(/\s+/).slice(0, 2).map((word) => word[0]?.toUpperCase()).join('');
  const nextBooking = query.data?.find((item) => item.booking?.status === 'booked')?.booking;

  return (
    <main className="account-page">
      <div className="account-aurora" />
      <header className="account-header glass-panel">
        <Link className="back-link glass-button" to={`/s/${slug}/`}><span aria-hidden="true">←</span> К студии</Link>
        <div className="account-header-title"><span className="account-status-light" /> Профиль клиента</div>
        <Link className="account-mark glass-button" to={`/s/${slug}/account`} aria-label="Личный кабинет">ЛК</Link>
      </header>

      <section className="profile-hero glass-panel">
        <button type="button" className="profile-avatar" onClick={() => fileRef.current?.click()} aria-label="Изменить фото профиля">
          {profile.avatar ? <img src={profile.avatar} alt="Фото профиля" /> : <span>{initials}</span>}
          <b aria-hidden="true">＋</b>
        </button>
        <input ref={fileRef} className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => chooseAvatar(event.target.files?.[0])} />
        <div className="profile-copy">
          <Text display="block" color="secondary">ВАШ ПРОФИЛЬ</Text>
          <Heading level={1}>{profile.name || 'Добро пожаловать'}</Heading>
          <Text display="block" color="secondary">Фото, контакты и автомобиль помогут быстрее записываться.</Text>
          <button type="button" className="glass-button avatar-change" onClick={() => fileRef.current?.click()}>{avatarBusy ? 'Обрабатываем фото…' : 'Изменить фото'}</button>
          {avatarError && <Text display="block" color="error" role="alert">{avatarError}</Text>}
        </div>
        <div className="profile-device-tag">Хранится на этом устройстве</div>
      </section>

      <section className="account-overview-grid">
        <article className="overview-tile glass-panel"><span className="overview-icon">↗</span><Text display="block" color="secondary">МОИ ЗАПИСИ</Text><Heading level={2}>{saved.length}</Heading><Text color="secondary">сохранено в кабинете</Text></article>
        <article className="overview-tile next-tile glass-panel"><span className="overview-icon">◷</span><Text display="block" color="secondary">БЛИЖАЙШИЙ ВИЗИТ</Text><Heading level={2}>{nextBooking ? new Date(nextBooking.starts_at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) : 'Пока нет'}</Heading><Text color="secondary">{nextBooking?.service_name ?? 'Выберите услугу в студии'}</Text></article>
      </section>

      <section className="profile-grid">
        <form className="profile-card glass-panel" onSubmit={(event) => { event.preventDefault(); saveClientProfile(profile); setSavedNotice(true); window.setTimeout(() => setSavedNotice(false), 2200); }}>
          <div className="card-heading"><div><Text display="block" color="secondary">ЛИЧНАЯ ИНФОРМАЦИЯ</Text><Heading level={2}>Контакты и авто</Heading></div><span>01</span></div>
          <label><span>Ваше имя</span><input value={profile.name} onChange={(event) => setProfile({ ...profile, name: event.target.value })} autoComplete="name" maxLength={80} placeholder="Как к вам обращаться" /></label>
          <label><span>Номер телефона</span><input value={profile.phone} onChange={(event) => setProfile({ ...profile, phone: event.target.value })} autoComplete="tel" type="tel" maxLength={20} placeholder="+7 999 000-00-00" /></label>
          <label className="car-field"><span>Автомобиль</span><input value={profile.car} onChange={(event) => setProfile({ ...profile, car: event.target.value })} maxLength={80} placeholder="Например, BMW X5" /><small>Подставим его автоматически при следующей записи.</small></label>
          <Button label={savedNotice ? '✓ Данные сохранены' : 'Сохранить профиль'} type="submit" variant="primary" size="lg" />
        </form>
        <aside className="profile-balance glass-panel"><div className="balance-orb">₽</div><Text display="block" color="secondary">ВАШ БАЛАНС</Text><Heading level={2}>0 ₽</Heading><Text display="block" color="secondary">Оплата с баланса появится после подключения платёжной системы.</Text><Button label="Пополнение скоро" type="button" variant="secondary" size="lg" isDisabled /></aside>
      </section>

      <section className="bookings-section">
        <div className="section-heading"><div><Text display="block" color="secondary">ИСТОРИЯ И ПЛАНЫ</Text><Heading level={2}>Мои записи</Heading></div><Link className="glass-button compact" to={`/s/${slug}/`}>＋ Новая запись</Link></div>
        {saved.length === 0 ? (
          <section className="account-empty glass-panel"><span className="empty-icon">✦</span><Heading level={2}>Записей пока нет</Heading><Text display="block" color="secondary">Выберите услугу — подтверждение появится здесь.</Text><Link className="glass-button primary" to={`/s/${slug}/`}>Посмотреть услуги</Link></section>
        ) : query.isPending ? <div className="account-empty glass-panel"><div className="loading-orb" /><Text>Загружаем записи…</Text></div> : query.isError ? (
          <div className="inline-error glass-panel"><Text color="error">Не удалось загрузить записи.</Text><Button label="Повторить" onClick={() => query.refetch()} /></div>
        ) : (
          <div className="account-bookings">{query.data?.map((item) => item.booking ? (
            <article className="account-booking glass-panel" key={item.id}>
              <div className="booking-card-top"><span className={`status-dot status-${item.booking.status}`} /><Text>{item.booking.status === 'cancelled' ? 'Отменена' : item.booking.status === 'done' ? 'Завершена' : item.booking.status === 'arrived' ? 'Клиент прибыл' : 'Подтверждена'}</Text></div>
              <Heading level={2}>{item.booking.service_name}</Heading><Text display="block" color="secondary">{formatWhen(item.booking.starts_at, item.booking.timezone ?? 'Europe/Moscow')}</Text>
              <div className="booking-card-bottom"><Text weight="semibold">{formatPrice(item.booking.price_cents)}</Text><Text color="secondary">№ {item.booking.id.slice(0, 8).toUpperCase()}</Text></div>
              {item.booking.status === 'booked' && item.booking.can_cancel && <Button label="Отменить запись" variant="destructive" isLoading={busy === item.id} isDisabled={Boolean(busy)} onClick={() => cancel(item)} />}
              {item.booking.status === 'booked' && item.booking.can_cancel === false && <Text display="block" color="secondary">Для отмены свяжитесь со студией.</Text>}
            </article>
          ) : <article className="account-booking glass-panel" key={item.id}><Heading level={2}>Запись недоступна</Heading><Text display="block" color="secondary">{item.error}</Text><Button label="Убрать из списка" variant="ghost" onClick={() => { bookingStore.remove(slug, item.id); setRefresh((v) => v + 1); }} /></article>)}</div>
        )}
      </section>
      <footer className="account-legal-links glass-panel"><Link to="/legal/terms">Условия</Link><Link to="/legal/privacy">Персональные данные</Link><Link to="/legal/cookies">Cookie</Link></footer>
    </main>
  );
}
