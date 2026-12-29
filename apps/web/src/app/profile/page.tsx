import type { Metadata } from 'next';
import { AuthFrame } from '@/components/auth/auth-frame';
import { ProfilePanel } from '@/components/profile-panel';

export const metadata: Metadata = {
  title: 'Profil | Öğrenci Yardımcısı',
};

export default function ProfilePage() {
  return (
    <AuthFrame
      description="Yalnızca hesabına ait temel profil bilgilerini ve e-posta adresini yönet."
      title="Profilim"
    >
      <ProfilePanel />
    </AuthFrame>
  );
}
