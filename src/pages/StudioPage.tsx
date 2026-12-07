import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { ApiError, type Booking, type Slot, type Studio } from '../lib/api';
import { api } from '../lib/client';
import { getClientProfile } from '../lib/client-profile';
import { createBookingStore } from '../lib/my-bookings';
import { formatDuration, formatPrice } from '../lib/money';
import { newIdempotencyKey, newToken } from '../lib/secrets';
import { dayLabel, slotTime, upcomingDays } from '../lib/time';
import { AccountAvatar } from '../components/AccountAvatar';
import './studio.css';

const bookingStore = createBookingStore(window.localStorage);

function mediaUrl(path: string | null | undefined) {
  const base = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!path || !base) return null;
  return `${base.replace(/\/$/, '')}/storage/v1/object/public/tenant-media/${path.split('/').map(encodeURIComponent).join('/')}`;
}
function accentStyle(accent: string) { return { '--studio-accent': /^#[0-9A-Fa-f]{6}$/.test(accent) ? accent : '#4690FF' } as React.CSSProperties; }

function BookingSheet({ studio, serviceId, onClose }: { studio: Studio; serviceId: string; onClose: () => void }) {
  const profile = getClientProfile();
  const [day, setDay] = useState('');
  const [slot, setSlot] = useState<Slot | null>(null);
  const [name, setName] = useState(profile.name);
  const [phone, setPhone] = useState(profile.phone);
  const [car, setCar] = useState(profile.car);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState<Booking | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const service = studio.services.find((item) => item.id === serviceId);
  const days = useMemo(() => upcomingDays(studio.timezone, 21).filter((date) => {
    const weekday = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
    const hours = studio.hours.find((item) => item.weekday === weekday);
    return !studio.days_off.includes(date) && Boolean(hours && !hours.closed);
  }), [studio]);
  const slots = useQuery({ queryKey: ['slots', studio.slug, serviceId, day], queryFn: () => api.slots(studio.slug, serviceId, day), enabled: Boolean(day && serviceId) });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && !submitting) onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, submitting]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!slot?.available || !service) return;
    setSubmitting(true); setError('');
    const token = newToken();
    try {
      const booking = await api.book({ slug: studio.slug, serviceId, startsAt: slot.starts_at, name: name.trim(), phone: phone.trim(), car: car.trim(), idempotencyKey: newIdempotencyKey(), token });
      bookingStore.add(studio.slug, { token, id: booking.id, startsAt: booking.starts_at, serviceName: booking.service_name });
      setSuccess(booking);
    } catch (caught) { setError(caught instanceof ApiError ? caught.message : 'Не удалось создать запись. Проверьте соединение.'); }
    finally { setSubmitting(false); }
  }

  return (
    <div className="booking-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !submitting) onClose(); }}>
      <section className="booking-sheet liquid-sheet" role="dialog" aria-modal="true" aria-label="Запись в студию">
        <div className="sheet-grip" />
        {success ? (
          <div className="success-view"><div className="success-mark">✓</div><Heading level={2}>Запись подтверждена</Heading><Text display="block" color="secondary">{success.service_name}</Text><Text display="block">{dayLabel(success.starts_at.slice(0, 10), studio.locale)} · {slotTime(success.starts_at, studio.timezone)}</Text><Button label="Готово" size="lg" variant="primary" onClick={onClose} /></div>
        ) : (
          <form onSubmit={submit}>
            <Heading level={2}>Запись на услугу</Heading>
            <Text display="block" color="secondary" className="sheet-service">{service?.name} · {service ? formatPrice(service.price_cents, studio.currency, studio.locale) : ''}</Text>
            <Text type="label" display="block" weight="semibold">Дата</Text>
            <div className="day-list">{days.map((date) => <button type="button" key={date} className={`day-chip ${day === date ? 'is-active' : ''}`} aria-pressed={day === date} onClick={() => { setDay(date); setSlot(null); }}>{dayLabel(date, studio.locale)}</button>)}</div>
            {day && <><Text type="label" display="block" weight="semibold">Время</Text>{slots.isPending ? <Text color="secondary">Ищем свободные окна…</Text> : slots.isError ? <Text color="error">Не удалось загрузить время.</Text> : <div className="slot-list">{slots.data?.map((item) => <button type="button" key={item.starts_at} disabled={!item.available} className={`slot-chip ${slot?.starts_at === item.starts_at ? 'is-active' : ''}`} onClick={() => setSlot(item)}>{slotTime(item.starts_at, studio.timezone)}</button>)}</div>}</>}
            {slot && <div className="contact-fields"><label><span>Ваше имя</span><input value={name} onChange={(event) => setName(event.target.value)} required maxLength={80} /></label><label><span>Телефон</span><input type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} required maxLength={20} /></label><label><span>Автомобиль</span><input value={car} onChange={(event) => setCar(event.target.value)} required maxLength={80} placeholder="Марка и модель" /></label></div>}
            {error && <Text display="block" color="error" role="alert">{error}</Text>}
            {slot && <button className="liquid-primary booking-submit" type="submit" disabled={submitting}>{submitting ? 'Записываем…' : 'Записаться'}</button>}
            <button className="liquid-ghost" type="button" onClick={onClose}>Закрыть</button>
          </form>
        )}
      </section>
    </div>
  );
}

export function StudioPage() {
  const { slug = '' } = useParams();
  const studio = useQuery({ queryKey: ['studio', slug], queryFn: () => api.studio(slug) });
  const [bookingService, setBookingService] = useState<string | null>(null);
  const [showBookings, setShowBookings] = useState(false);
  const [activeNav, setActiveNav] = useState('studio');
  if (studio.isPending) return <main className="studio-loading"><div className="loading-orb" /><Text>Загрузка студии…</Text></main>;
  if (studio.isError) { const notFound = studio.error instanceof ApiError && studio.error.status === 404; return <main className="studio-error"><Heading level={1}>{notFound ? 'Студия не найдена' : 'Не удалось загрузить'}</Heading><Text>{studio.error instanceof Error ? studio.error.message : 'Ошибка'}</Text></main>; }
  const s = studio.data;
  const hero = mediaUrl(s.hero_path); const logo = mediaUrl(s.logo_path);
  function scrollTo(id: string) { setActiveNav(id); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  return (
    <main className="studio-app" style={accentStyle(s.accent)}>
      <header className="top-glass-bar"><LinkToAccount slug={s.slug} /><AccountAvatar slug={s.slug} /></header>
      <section className="hero" id="studio">{hero && <img className="hero-image" src={hero} alt="" />}<div className="hero-shade" /><div className="hero-content">{logo && <img className="studio-logo" src={logo} alt={s.name} />}<Heading level={1}>{s.name}</Heading><Text display="block" color="inherit">{s.description}</Text></div></section>
      <section className="studio-info glass-panel"><Text display="block" weight="semibold">{s.address}</Text>{s.phone && <a className="phone-link" href={`tel:${s.phone}`}>{s.phone}</a>}</section>
      <section className="services-section" id="services"><div className="section-heading"><Heading level={2}>Услуги</Heading><Text color="secondary">Выберите подходящий уход</Text></div><div className="service-list">{s.services.map((service) => <article className="service-card liquid-card" key={service.id}><div><Heading level={3}>{service.name}</Heading><Text display="block" color="secondary">{formatDuration(service.duration_minutes)}</Text></div><div className="service-action"><Text weight="semibold">{formatPrice(service.price_cents, s.currency, s.locale)}</Text><button className="liquid-primary" type="button" onClick={() => setBookingService(service.id)}>Записаться</button></div></article>)}</div></section>
      <section className="gallery-section glass-panel" id="gallery"><Text color="secondary">НАША СТУДИЯ</Text><Heading level={2}>О деталинге</Heading><Text display="block" color="secondary">{s.description}</Text></section>
      {s.status === 'preview' && <p className="preview-note">Демо-режим · данные для примера</p>}
      {bookingService && <BookingSheet studio={s} serviceId={bookingService} onClose={() => setBookingService(null)} />}
      <nav className="bottom-nav liquid-nav" aria-label="Основная навигация"><button type="button" className={activeNav === 'studio' ? 'is-active' : ''} onClick={() => scrollTo('studio')}><span>⌂</span><small>Студия</small></button><button type="button" className={activeNav === 'services' ? 'is-active' : ''} onClick={() => scrollTo('services')}><span>✦</span><small>Услуги</small></button><button type="button" onClick={() => setShowBookings(true)}><span>▤</span><small>Записи</small></button></nav>
    </main>
  );
}

function LinkToAccount({ slug }: { slug: string }) { const profile = getClientProfile(); return <a className="top-account-label liquid-pill" href={`/s/${slug}/account`}><span>{profile.name ? 'Личный кабинет' : 'Войти в кабинет'}</span></a>; }
