import type { Metadata } from "next";
import { AuthFrame } from "@/components/auth/auth-frame";
import { AuthPanel } from "@/components/auth/auth-panel";

export const metadata: Metadata = {
  title: "Giriş yap | Öğrenci Yardımcısı",
};

export default function LoginPage() {
  return (
    <AuthFrame
      description="Hesabına güvenli şekilde eriş."
      title="Tekrar hoş geldin"
    >
      <AuthPanel mode="login" />
    </AuthFrame>
  );
}
