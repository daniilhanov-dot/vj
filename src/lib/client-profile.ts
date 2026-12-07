export type ClientProfile = {
  name: string;
  phone: string;
  car: string;
  avatar: string;
};

const PROFILE_KEY = 'studio-booking:client-profile:v1';
const EMPTY: ClientProfile = { name: '', phone: '', car: '', avatar: '' };

export function getClientProfile(): ClientProfile {
  try {
    const parsed = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? '{}');
    return {
      name: typeof parsed.name === 'string' ? parsed.name : '',
      phone: typeof parsed.phone === 'string' ? parsed.phone : '',
      car: typeof parsed.car === 'string' ? parsed.car : '',
      avatar: typeof parsed.avatar === 'string' ? parsed.avatar : '',
    };
  } catch {
    return EMPTY;
  }
}

export function saveClientProfile(profile: ClientProfile): void {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Private mode or an oversized image: keep the UI usable.
  }
}

export function resizeAvatar(file: File, maxSize = 512): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Выберите изображение'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Не удалось прочитать изображение'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('Не удалось обработать изображение'));
      image.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(image.width * scale);
        canvas.height = Math.round(image.height * scale);
        const context = canvas.getContext('2d');
        if (!context) {
          reject(new Error('Обработка изображения недоступна'));
          return;
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
