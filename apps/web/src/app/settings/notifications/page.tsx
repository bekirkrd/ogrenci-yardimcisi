import type { Metadata } from 'next';
import { AuthFrame } from '@/components/auth/auth-frame';
import { NotificationPreferencesPanel } from '@/components/notification-preferences-panel';

export const metadata: Metadata = {
  title: 'Bildirim tercihleri | Öğrenci Yardımcısı',
};

export default function NotificationPreferencesPage() {
  return (
    <AuthFrame
      description="Hatırlatma zamanlarını ve bildirim kanallarını seç."
      title="Bildirim tercihleri"
    >
      <NotificationPreferencesPanel />
    </AuthFrame>
  );
}
