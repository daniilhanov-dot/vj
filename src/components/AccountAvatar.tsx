import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getClientProfile, type ClientProfile } from '../lib/client-profile';

export function AccountAvatar({ slug }: { slug: string }) {
  const [profile, setProfile] = useState<ClientProfile>(getClientProfile);

  useEffect(() => {
    const syncProfile = () => setProfile(getClientProfile());
    window.addEventListener('storage', syncProfile);
    window.addEventListener('client-profile-updated', syncProfile);
    return () => {
      window.removeEventListener('storage', syncProfile);
      window.removeEventListener('client-profile-updated', syncProfile);
    };
  }, []);

  const initials = (profile.name || 'ЛК').trim().split(/\s+/).slice(0, 2).map((word) => word[0]?.toUpperCase()).join('');
  return (
    <Link className="top-account-avatar" to={`/s/${slug}/account`} aria-label="Открыть личный кабинет">
      {profile.avatar ? <img src={profile.avatar} alt="" /> : <span>{initials}</span>}
    </Link>
  );
}
