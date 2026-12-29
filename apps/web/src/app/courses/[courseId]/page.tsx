import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CourseDetailPage } from '@/components/course-detail-page';

export const metadata: Metadata = {
  title: 'Ders | Öğrenci Yardımcısı',
};

export default function CourseDetailRoute() {
  return (
    <Suspense
      fallback={
        <main
          aria-busy="true"
          className="flex min-h-screen items-center justify-center bg-background"
          role="status"
        >
          Dersi yükleniyor…
        </main>
      }
    >
      <CourseDetailPage />
    </Suspense>
  );
}
