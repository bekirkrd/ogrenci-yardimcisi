import type { Metadata } from 'next';
import { AuthFrame } from '@/components/auth/auth-frame';
import { ConfirmEmailChangePanel } from '@/components/confirm-email-change-panel';

export const metadata: Metadata = {
  title: 'E-posta doğrulama | Öğrenci Yardımcısı',
};

export default function ConfirmEmailChangePage() {
  return (
    <AuthFrame
      description="E-posta değişikliğini yalnızca tek kullanımlık doğrulama bağlantısıyla tamamla."
      title="Yeni e-posta adresini doğrula"
    >
      <ConfirmEmailChangePanel />
    </AuthFrame>
  );
}
