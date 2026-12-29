import type { Metadata } from "next";
import { AuthFrame } from "@/components/auth/auth-frame";
import { AuthPanel } from "@/components/auth/auth-panel";

export const metadata: Metadata = {
  title: "Parola yenileme | Öğrenci Yardımcısı",
};

export default function ForgotPasswordPage() {
  return (
    <AuthFrame
      description="Hesabına ait adresi gir. Uygunsa parola yenileme bağlantısı göndeririz."
      title="Parolanı mı unuttun?"
    >
      <AuthPanel mode="forgot" />
    </AuthFrame>
  );
}
