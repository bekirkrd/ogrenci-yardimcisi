import { BookOpenCheck } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from "@/components/ui/card";

export function AuthFrame({
  children,
  description,
  title,
}: {
  children: ReactNode;
  description: string;
  title: string;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-10 sm:px-6">
      <div className="w-full max-w-md">
        <Link
          className="mb-6 inline-flex min-h-11 items-center gap-3 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-focus"
          href="/"
        >
          <span className="flex size-11 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <BookOpenCheck aria-hidden="true" className="size-6" />
          </span>
          <span className="text-sm font-bold tracking-tight text-foreground">
            öğrenci yardımcısı
          </span>
        </Link>
        <Card>
          <CardHeader>
            <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
            <CardDescription className="leading-6">{description}</CardDescription>
          </CardHeader>
          <CardContent>{children}</CardContent>
        </Card>
      </div>
    </main>
  );
}
