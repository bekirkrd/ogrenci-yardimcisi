import type { Metadata } from 'next';
import { StudentAssignmentsPage } from '@/components/assignments-page';

export const metadata: Metadata = {
  title: 'Ödevler | Öğrenci Yardımcısı',
};

export default function AssignmentsRoute() {
  return <StudentAssignmentsPage />;
}
