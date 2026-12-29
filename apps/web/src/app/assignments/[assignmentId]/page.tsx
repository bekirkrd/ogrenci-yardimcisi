import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StudentAssignmentDetailPage } from '@/components/assignments-page';

export const metadata: Metadata = {
  title: 'Ödev ayrıntısı | Öğrenci Yardımcısı',
};

export default function AssignmentDetailRoute() {
  return (
    <Suspense
      fallback={
        <main
          aria-busy="true"
          className="flex min-h-screen items-center justify-center bg-background"
          role="status"
        >
          Ödev yükleniyor…
        </main>
      }
    >
      <StudentAssignmentDetailPage />
    </Suspense>
  );
}
