import type { Metadata } from "next";
import { AuthFrame } from "@/components/auth/auth-frame";
import { AuthPanel } from "@/components/auth/auth-panel";

export const metadata: Metadata = {
  title: "E-posta doğrulama | Öğrenci Yardımcısı",
};

export default function VerifyEmailPage() {
  return (
    <AuthFrame
      description="E-posta adresini doğrulayarak hesabını etkinleştir."
      title="E-posta doğrulama"
    >
      <AuthPanel mode="verify" />
    </AuthFrame>
  );
}
