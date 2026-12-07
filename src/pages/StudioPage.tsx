import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { ApiError } from '../lib/api';
import { api } from '../lib/client';
import { formatDuration, formatPrice } from '../lib/money';

/** Временная страница студии: реальные данные из БД с состояниями loading / error / success.
 *  Настоящие экраны (главная, запись, «Моя запись») строятся поверх шаблонов Astryx на следующем шаге. */
export function StudioPage() {
  const { slug = '' } = useParams();
  const studio = useQuery({ queryKey: ['studio', slug], queryFn: () => api.studio(slug) });

  if (studio.isPending) return <Text display="block">Загрузка…</Text>;

  if (studio.isError) {
    const notFound = studio.error instanceof ApiError && studio.error.status === 404;
    return (
      <>
        <Heading level={1}>{notFound ? 'Студия не найдена' : 'Не удалось загрузить'}</Heading>
        <Text display="block">{studio.error instanceof Error ? studio.error.message : 'Ошибка'}</Text>
        {!notFound && <Button label="Повторить" onClick={() => studio.refetch()} isLoading={studio.isFetching} />}
      </>
    );
  }

  const s = studio.data;
  return (
    <>
      <Heading level={1}>{s.name}</Heading>
      <Text display="block">{s.description}</Text>
      <Text display="block" color="secondary">{s.address} · {s.phone}</Text>
      <Heading level={2}>Услуги</Heading>
      {s.services.map((svc) => (
        <Text key={svc.id} display="block">
          {svc.name} — {formatPrice(svc.price_cents, s.currency, s.locale)} · {formatDuration(svc.duration_minutes)}
        </Text>
      ))}
      {s.status === 'preview' && <Text display="block" color="secondary">Образец: данные демонстрационные</Text>}
    </>
  );
}
