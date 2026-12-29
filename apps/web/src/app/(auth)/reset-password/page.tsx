import type { Metadata } from "next";
import { AuthFrame } from "@/components/auth/auth-frame";
import { AuthPanel } from "@/components/auth/auth-panel";

export const metadata: Metadata = {
  title: "Parolayı yenile | Öğrenci Yardımcısı",
};

export default function ResetPasswordPage() {
  return (
    <AuthFrame
      description="E-postandaki kısa ömürlü bağlantıyla yeni bir parola belirle."
      title="Yeni parola"
    >
      <AuthPanel mode="reset" />
    </AuthFrame>
  );
}
