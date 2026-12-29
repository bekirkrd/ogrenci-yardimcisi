import type { Metadata } from "next";
import { AuthFrame } from "@/components/auth/auth-frame";
import { AuthPanel } from "@/components/auth/auth-panel";

export const metadata: Metadata = {
  title: "Hesap oluştur | Öğrenci Yardımcısı",
};

export default function RegisterPage() {
  return (
    <AuthFrame
      description="Hesabını oluşturmak için e-posta adresini doğrulaman gerekecek."
      title="Hesap oluştur"
    >
      <AuthPanel mode="register" />
    </AuthFrame>
  );
}
