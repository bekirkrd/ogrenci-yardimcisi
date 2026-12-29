import type { Metadata } from "next";
import { AuthFrame } from "@/components/auth/auth-frame";
import { AccountPanel } from "@/components/auth/account-panel";

export const metadata: Metadata = {
  title: "Hesabım | Öğrenci Yardımcısı",
};

export default function AccountPage() {
  return (
    <AuthFrame
      description="Oturumlarını ve güvenlik ayarlarını yönet."
      title="Hesabım"
    >
      <AccountPanel />
    </AuthFrame>
  );
}
