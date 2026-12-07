import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Link } from 'react-router-dom';
import { getClientProfile } from '../lib/client-profile';

export function AccountAvatar({ slug }: { slug: string }) {
  const [profile] = useState(getClientProfile);
  const initials = (profile.name || 'ЛК').trim().split(/\s+/).slice(0, 2).map((word) => word[0]?.toUpperCase()).join('');
  return (
    <Link className="top-account-avatar" to={`/s/${slug}/account`} aria-label="Открыть личный кабинет">
      {profile.avatar ? <img src={profile.avatar} alt="" /> : <span>{initials}</span>}
    </Link>
  );
}
