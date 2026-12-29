import type { Metadata } from 'next';
import { AdminAcademicsPage } from '@/components/admin-academics-page';

export const metadata: Metadata = {
  title: 'Akademik yönetimi | Öğrenci Yardımcısı',
};

export default function AdminAcademicsRoute() {
  return <AdminAcademicsPage />;
}
