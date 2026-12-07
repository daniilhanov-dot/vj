import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { ApiError, type Booking, type Slot, type Studio } from '../lib/api';
import { api } from '../lib/client';
import { formatDuration, formatPrice } from '../lib/money';
import { dayLabel, slotTime, upcomingDays } from '../lib/time';
import { newIdempotencyKey, newToken } from '../lib/secrets';
import './studio.css';

function mediaUrl(path: string | null | undefined) {
  if (!path) return null;
  const url = import.meta.env.VITE_SUPABASE_URL as string;
  return `${url.replace(/\/$/, '')}/storage/v1/object/public/tenant-media/${path}`;
}

function accentStyle(accent: string) {
  return { '--studio-accent': /^#[0-9A-Fa-f]{6}$/.test(accent) ? accent : '#4690FF' } as React.CSSProperties;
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
  const days = useMemo(() => upcomingDays(studio.timezone, 14).filter((date) => {
    const weekday = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
    const hours = studio.hours.find((item) => item.weekday === weekday);
    return !studio.days_off.includes(date) && hours && !hours.closed;
  }), [studio]);

  const slots = useQuery({
    queryKey: ['slots', studio.slug, serviceId, day],
    queryFn: () => api.slots(studio.slug, serviceId, day),
    enabled: Boolean(day && serviceId),
  });

  async function submit(event: React.FormEvent) {
    event.preventEvent?.();
    event.preventDefault();
    if (!slot?.available) return;
    setSubmitting(true);
    setError('');
    try {
      const token = newToken();
      const booking = await api.book({
        slug: studio.slug,
        serviceId,
        startsAt: slot.starts_at,
        name: name.trim(),
        phone: phone.trim(),
        car: car.trim(),
        idempotencyKey: newIdempotencyKey(),
        token,
      });
      const raw = localStorage.getItem(`my-bookings:${studio.slug}`);
      const list = raw ? JSON.parse(raw) : [];
      localStorage.setItem(`my-bookings:${studio.slug}`, JSON.stringify([
        { token, id: booking.id, startsAt: booking.starts_at, serviceName: booking.service_name },
        ...list,
      ].slice(0, 20)));
      setSuccess(booking);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Не удалось создать запись');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="booking-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="booking-sheet" role="dialog" aria-modal="true" aria-label="Запись в студию">
        <div className="sheet-grip" />
        {success ? (
          <div className="success-view">
            <div className="success-mark">✓</div>
            <Heading level={2}>Запись подтверждена</Heading>
            <Text display="block" color="secondary">{success.service_name}</Text>
            <Text display="block">{dayLabel(success.starts_at.slice(0, 10), studio.locale)} · {slotTime(success.starts_at, studio.timezone)}</Text>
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
                <button
                  type="button"
                  key={date}
                  className={`day-chip ${day === date ? 'is-active' : ''}`}
                  onClick={() => { setDay(date); setSlot(null); }}
                >
                  {dayLabel(date, studio.locale)}
                </button>
              ))}
            </div>

            {day && (
              <>
                <Text type="label" display="block" weight="semibold">Время</Text>
                {slots.isPending ? <Text display="block" color="secondary">Ищем свободные окна…</Text> : (
                  <div className="slot-list">
                    {slots.data?.map((item) => (
                      <button
                        type="button"
                        key={item.starts_at}
                        disabled={!item.available}
                        className={`slot-chip ${slot?.starts_at === item.starts_at ? 'is-active' : ''}`}
                        onClick={() => setSlot(item)}
                      >
                        {slotTime(item.starts_at, studio.timezone)}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            {slot && (
              <div className="contact-fields">
                <label>
                  <span>Ваше имя</span>
                  <input value={name} onChange={(event) => setName(event.target.value)} minLength={1} maxLength={80} required placeholder="Имя" />
                </label>
                <label>
                  <span>Телефон</span>
                  <input value={phone} onChange={(event) => setPhone(event.target.value)} minLength={6} maxLength={20} required placeholder="+7 999 000-00-00" />
                </label>
                <label>
                  <span>Автомобиль</span>
                  <input value={car} onChange={(event) => setCar(event.target.value)} minLength={1} maxLength={80} required placeholder="Марка и модель" />
                </label>
              </div>
            )}

            {error && <Text display="block" color="error">{error}</Text>}
            {slot && <Button label="Записаться" size="lg" variant="primary" type="submit" isLoading={submitting} />}
            <Button label="Отмена" size="lg" variant="ghost" onClick={onClose} />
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
        {hero && <img className="hero-image" src={hero} alt="" />}
        <div className="hero-shade" />
        <div className="hero-content">
          {logo && <img className="studio-logo" src={logo} alt={s.name} />}
          <Heading level={1}>{s.name}</Heading>
          <Text display="block" color="inherit">{s.description}</Text>
        </div>
      </section>

      <section className="studio-info">
        <Text display="block" weight="semibold">{s.address}</Text>
        <a className="phone-link" href={`tel:${s.phone}`}>{s.phone}</a>
      </section>

      <section className="services-section" id="services">
        <div className="section-heading">
          <Heading level={2}>Услуги</Heading>
          <Text color="secondary">Выберите то, что нужно</Text>
        </div>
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
      </section>

      <section className="gallery-section" id="gallery">
        <Heading level={2}>О студии</Heading>
        <Text display="block" color="secondary">Современное оборудование, бережный подход и понятный результат для вашего автомобиля.</Text>
      </section>

      {bookingService && (
        <BookingSheet studio={s} serviceId={bookingService} onClose={() => setBookingService(null)} />
      )}

      <nav className="bottom-nav" aria-label="Основная навигация">
        <button type="button" className={activeNav === 'studio' ? 'is-active' : ''} onClick={() => scrollTo('studio')}>
          <span>⌂</span><small>Студия</small>
        </button>
        <button type="button" className={activeNav === 'services' ? 'is-active' : ''} onClick={() => scrollTo('services')}>
          <span>✦</span><small>Услуги</small>
        </button>
        <button type="button" className={activeNav === 'gallery' ? 'is-active' : ''} onClick={() => scrollTo('gallery')}>
          <span>▦</span><small>О нас</small>
        </button>
      </nav>
    </main>
  );
}
