import type { Metadata } from 'next';
import { CoursesPage } from '@/components/courses-page';

export const metadata: Metadata = {
  title: 'Dersler | Öğrenci Yardımcısı',
};

export default function CoursesRoute() {
  return <CoursesPage />;
}
