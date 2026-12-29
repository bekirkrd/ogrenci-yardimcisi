import type { Metadata } from "next";
import { Geist } from "next/font/google";
import type { ReactNode } from "react";
import { ToastProvider } from "@/components/ui/toast";
import "./globals.css";
import { ConnectionStatus } from "@/components/connection-status";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Öğrenci Yardımcısı",
  description: "Öğrenme alanın için sade ve erişilebilir bir tasarım sistemi.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="tr" className={`${geistSans.variable} h-full antialiased`}>
      <body className="min-h-full bg-background font-sans text-foreground">
        <ConnectionStatus />
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
