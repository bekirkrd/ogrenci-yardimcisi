import type { Metadata } from 'next';
import { StudentDashboard } from '@/components/student-dashboard';

export const metadata: Metadata = {
  title: 'Öğrenci Paneli | Öğrenci Yardımcısı',
};

export default function HomePage() {
  return <StudentDashboard />;
}
