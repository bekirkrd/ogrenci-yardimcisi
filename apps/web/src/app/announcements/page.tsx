import type { Metadata } from 'next';
import { AnnouncementsPage } from '@/components/announcements-page';

export const metadata: Metadata = {
  title: 'Duyurular | Öğrenci Yardımcısı',
};

export default function AnnouncementsRoute() {
  return <AnnouncementsPage />;
}
