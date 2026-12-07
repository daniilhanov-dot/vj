import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { ApiError, type Booking, type Slot, type Studio } from '../lib/api';
import { api } from '../lib/client';
import { createBookingStore } from '../lib/my-bookings';
import { formatDuration, formatPrice } from '../lib/money';
import { newIdempotencyKey, newToken } from '../lib/secrets';
import { formatWhen, dayLabel, slotTime, upcomingDays } from '../lib/time';
import './studio.css';

const bookingStore = createBookingStore(window.localStorage);

function mediaUrl(path: string | null | undefined) {
  const base = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!path || !base) return null;
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  return `${base.replace(/\/$/, '')}/storage/v1/object/public/tenant-media/${encodedPath}`;
}

function accentStyle(accent: string): CSSProperties {
  return { '--studio-accent': /^#[0-9A-Fa-f]{6}$/.test(accent) ? accent : '#4690FF' } as CSSProperties;
}

function BookingSheet({ studio, serviceId, onClose }: { studio: Studio; serviceId: string; onClose: () => void }) {
  const [day, setDay] = useState('');
  const [slot, setSlot] = useState<Slot | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [car, setCar] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState<Booking | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const service = studio.services.find((item) => item.id === serviceId);

  const days = useMemo(() => upcomingDays(studio.timezone, 21).filter((date) => {
    const weekday = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
    const hours = studio.hours.find((item) => item.weekday === weekday);
    return !studio.days_off.includes(date) && Boolean(hours && !hours.closed);
  }), [studio]);

  const slots = useQuery({
    queryKey: ['slots', studio.slug, serviceId, day],
    queryFn: () => api.slots(studio.slug, serviceId, day),
    enabled: Boolean(day && serviceId),
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, submitting]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!slot?.available || !service) return;
    setSubmitting(true);
    setError('');
    const token = newToken();
    const idempotencyKey = newIdempotencyKey();
    try {
      const booking = await api.book({
        slug: studio.slug,
        serviceId,
        startsAt: slot.starts_at,
        name: name.trim(),
        phone: phone.trim(),
        car: car.trim(),
        idempotencyKey,
        token,
      });
      bookingStore.add(studio.slug, {
        token,
        id: booking.id,
        startsAt: booking.starts_at,
        serviceName: booking.service_name,
      });
      setSuccess(booking);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Не удалось создать запись. Проверьте соединение и попробуйте ещё раз.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="booking-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !submitting) onClose();
    }}>
      <section className="booking-sheet" role="dialog" aria-modal="true" aria-label="Запись в студию">
        <div className="sheet-grip" />
        {success ? (
          <div className="success-view">
            <div className="success-mark" aria-hidden="true">✓</div>
            <Heading level={2}>Запись подтверждена</Heading>
            <Text display="block" color="secondary">{success.service_name}</Text>
            <Text display="block">{formatWhen(success.starts_at, studio.timezone, studio.locale)}</Text>
            <Text display="block" color="secondary">Номер записи: {success.id.slice(0, 8).toUpperCase()}</Text>
            <Button label="Готово" size="lg" variant="primary" onClick={onClose} />
          </div>
        ) : (
          <form onSubmit={submit}>
            <Heading level={2}>Запись на услугу</Heading>
            <Text display="block" color="secondary" className="sheet-service">
              {service?.name} · {service ? formatPrice(service.price_cents, studio.currency, studio.locale) : ''}
            </Text>

            <Text type="label" display="block" weight="semibold">Дата</Text>
            <div className="day-list" aria-label="Выберите дату">
              {days.map((date) => (
                <button type="button" key={date} className={`day-chip ${day === date ? 'is-active' : ''}`}
                  aria-pressed={day === date} onClick={() => { setDay(date); setSlot(null); }}>
                  {dayLabel(date, studio.locale)}
                </button>
              ))}
              {days.length === 0 && <Text color="secondary">Пока нет доступных дат для записи.</Text>}
            </div>

            {day && (
              <>
                <Text type="label" display="block" weight="semibold">Время</Text>
                {slots.isPending ? <Text display="block" color="secondary">Ищем свободные окна…</Text> : slots.isError ? (
                  <div className="inline-error">
                    <Text display="block" color="error">Не удалось загрузить свободное время.</Text>
                    <Button label="Повторить" variant="ghost" onClick={() => slots.refetch()} isLoading={slots.isFetching} />
                  </div>
                ) : slots.data?.some((item) => item.available) ? (
                  <div className="slot-list" aria-label="Доступное время">
                    {slots.data.map((item) => (
                      <button type="button" key={item.starts_at} disabled={!item.available}
                        aria-pressed={slot?.starts_at === item.starts_at}
                        className={`slot-chip ${slot?.starts_at === item.starts_at ? 'is-active' : ''}`}
                        onClick={() => setSlot(item)}>
                        {slotTime(item.starts_at, studio.timezone)}
                      </button>
                    ))}
                  </div>
                ) : <Text display="block" color="secondary">На эту дату свободных окон нет. Выберите другой день.</Text>}
              </>
            )}

            {slot && (
              <div className="contact-fields">
                <label><span>Ваше имя</span>
                  <input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} minLength={1} maxLength={80} required placeholder="Имя" />
                </label>
                <label><span>Телефон</span>
                  <input type="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} minLength={6} maxLength={20} required placeholder="+7 999 000-00-00" />
                </label>
                <label><span>Автомобиль</span>
                  <input autoComplete="off" value={car} onChange={(event) => setCar(event.target.value)} minLength={1} maxLength={80} required placeholder="Марка и модель" />
                </label>
              </div>
            )}

            {error && <Text display="block" color="error" role="alert">{error}</Text>}
            {slot && <Button label="Записаться" size="lg" variant="primary" type="submit" isLoading={submitting} />}
            <Button label="Закрыть" size="lg" variant="ghost" type="button" onClick={onClose} isDisabled={submitting} />
          </form>
        )}
      </section>
    </div>
  );
}

function MyBookings({ slug, timezone, locale, onClose }: { slug: string; timezone: string; locale?: string; onClose: () => void }) {
  const [refresh, setRefresh] = useState(0);
  const [busyToken, setBusyToken] = useState<string | null>(null);
  const saved = useMemo(() => bookingStore.list(slug), [slug, refresh]);
  const bookings = useQuery({
    queryKey: ['my-bookings', slug, refresh],
    queryFn: async () => Promise.all(saved.map(async (item) => ({
      saved: item,
      booking: await api.myBooking(item.token),
    }))),
    enabled: saved.length > 0,
    retry: 1,
  });

  async function cancel(token: string, id: string) {
    setBusyToken(token);
    try {
      await api.cancel(token);
      setRefresh((value) => value + 1);
    } catch {
      // Query data remains visible; the list is refreshed below so the API message can be retried.
      setRefresh((value) => value + 1);
    } finally {
      setBusyToken(null);
    }
  }

  return (
    <div className="booking-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busyToken) onClose();
    }}>
      <section className="booking-sheet my-bookings-sheet" role="dialog" aria-modal="true" aria-label="Мои записи">
        <div className="sheet-grip" />
        <Heading level={2}>Мои записи</Heading>
        <Text display="block" color="secondary">Список хранится только на этом устройстве.</Text>
        {saved.length === 0 ? (
          <div className="empty-bookings"><Text display="block">На этом устройстве пока нет сохранённых записей.</Text></div>
        ) : bookings.isPending ? (
          <Text display="block">Загружаем записи…</Text>
        ) : bookings.isError ? (
          <div className="inline-error">
            <Text display="block" color="error">Не удалось загрузить записи.</Text>
            <Button label="Повторить" variant="ghost" onClick={() => bookings.refetch()} isLoading={bookings.isFetching} />
          </div>
        ) : (
          <div className="my-booking-list">
            {bookings.data?.map(({ saved: item, booking }) => (
              <article className="my-booking-card" key={item.id}>
                <Heading level={3}>{booking.service_name}</Heading>
                <Text display="block">{formatWhen(booking.starts_at, timezone, locale)}</Text>
                <Text display="block" color="secondary">{formatPrice(booking.price_cents, 'RUB', locale)} · {booking.status === 'cancelled' ? 'Отменена' : booking.status === 'done' ? 'Завершена' : 'Подтверждена'}</Text>
                {booking.status === 'booked' && booking.can_cancel && (
                  <Button label="Отменить запись" variant="destructive" isLoading={busyToken === item.token}
                    isDisabled={Boolean(busyToken)} onClick={() => cancel(item.token, item.id)} />
                )}
                {booking.status === 'booked' && booking.can_cancel === false && (
                  <Text display="block" color="secondary">Онлайн-отмена уже недоступна. Позвоните в студию.</Text>
                )}
              </article>
            ))}
          </div>
        )}
        <Button label="Закрыть" size="lg" variant="ghost" onClick={onClose} isDisabled={Boolean(busyToken)} />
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

  if (studio.isPending) return <main className="studio-loading"><Text>Загрузка…</Text></main>;

  if (studio.isError) {
    const notFound = studio.error instanceof ApiError && studio.error.status === 404;
    return (
      <main className="studio-error">
        <Heading level={1}>{notFound ? 'Студия не найдена' : 'Не удалось загрузить'}</Heading>
        <Text display="block">{studio.error instanceof Error ? studio.error.message : 'Ошибка'}</Text>
        {!notFound && <Button label="Повторить" onClick={() => studio.refetch()} isLoading={studio.isFetching} />}
      </main>
    );
  }

  const s = studio.data;
  const hero = mediaUrl(s.hero_path);
  const logo = mediaUrl(s.logo_path);

  function scrollTo(id: string) {
    setActiveNav(id);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  return (
    <main className="studio-app" style={accentStyle(s.accent)}>
      <section className="hero" id="studio">
        {hero && <img className="hero-image" src={hero} alt="" onError={(event) => { event.currentTarget.style.display = 'none'; }} />}
        <div className="hero-shade" />
        <div className="hero-content">
          {logo && <img className="studio-logo" src={logo} alt={s.name} onError={(event) => { event.currentTarget.style.display = 'none'; }} />}
          <Heading level={1}>{s.name}</Heading>
          <Text display="block" color="inherit">{s.description}</Text>
        </div>
      </section>

      <section className="studio-info">
        <Text display="block" weight="semibold">{s.address}</Text>
        {s.phone && <a className="phone-link" href={`tel:${s.phone}`}>{s.phone}</a>}
      </section>

      <section className="services-section" id="services">
        <div className="section-heading">
          <Heading level={2}>Услуги</Heading>
          <Text color="secondary">Выберите то, что нужно</Text>
        </div>
        {s.services.length ? (
          <div className="service-list">
            {s.services.map((service) => (
              <article className="service-card" key={service.id}>
                <div>
                  <Heading level={3}>{service.name}</Heading>
                  <Text display="block" color="secondary">{formatDuration(service.duration_minutes)}</Text>
                </div>
                <div className="service-action">
                  <Text weight="semibold">{formatPrice(service.price_cents, s.currency, s.locale)}</Text>
                  <Button label="Записаться" variant="primary" onClick={() => setBookingService(service.id)} />
                </div>
              </article>
            ))}
          </div>
        ) : <Text display="block" color="secondary">Список услуг скоро появится.</Text>}
      </section>

      <section className="gallery-section" id="gallery">
        <Heading level={2}>О студии</Heading>
        <Text display="block" color="secondary">{s.description}</Text>
      </section>

      {s.status === 'preview' && <p className="preview-note">Демо-режим · данные для примера</p>}
      {bookingService && <BookingSheet studio={s} serviceId={bookingService} onClose={() => setBookingService(null)} />}
      {showBookings && <MyBookings slug={s.slug} timezone={s.timezone} locale={s.locale} onClose={() => setShowBookings(false)} />}

      <nav className="bottom-nav" aria-label="Основная навигация">
        <button type="button" className={activeNav === 'studio' ? 'is-active' : ''} onClick={() => scrollTo('studio')}>
          <span aria-hidden="true">⌂</span><small>Студия</small>
        </button>
        <button type="button" className={activeNav === 'services' ? 'is-active' : ''} onClick={() => scrollTo('services')}>
          <span aria-hidden="true">✦</span><small>Услуги</small>
        </button>
        <button type="button" className={showBookings ? 'is-active' : ''} onClick={() => setShowBookings(true)}>
          <span aria-hidden="true">▤</span><small>Мои записи</small>
        </button>
      </nav>
    </main>
  );
}
