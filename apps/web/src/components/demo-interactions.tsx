"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/components/ui/toast";

export function DemoInteractions() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const { toast } = useToast();
  const queryIsInvalid = attemptedSubmit && query.trim().length === 0;

  function submitDemoForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttemptedSubmit(true);

    if (query.trim().length === 0) {
      return;
    }

    toast({
      description: "Herhangi bir bilgi kaydedilmedi veya gönderilmedi.",
      title: "Örnek form tamamlandı",
      tone: "success",
    });
    setQuery("");
    setAttemptedSubmit(false);
  }

  return (
    <div className="space-y-6">
      <form className="grid gap-5 sm:grid-cols-2" onSubmit={submitDemoForm} noValidate>
        <div className="space-y-2">
          <label className="text-sm font-semibold text-foreground" htmlFor="demo-search">
            Ders adı
          </label>
          <Input
            aria-describedby={queryIsInvalid ? "demo-search-error" : "demo-search-help"}
            aria-invalid={queryIsInvalid}
            autoComplete="off"
            id="demo-search"
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Bir ders adı yaz"
            value={query}
          />
          {queryIsInvalid ? (
            <p className="text-sm font-medium text-danger" id="demo-search-error" role="alert">
              Devam etmek için bir ders adı gir.
            </p>
          ) : (
            <p className="text-xs leading-5 text-muted" id="demo-search-help">
              Örnek durum; bilgi sunucuya gönderilmez.
            </p>
          )}
        </div>

        <div className="space-y-2">
          <label className="text-sm font-semibold text-foreground" htmlFor="demo-select">
            Görünüm filtresi
          </label>
          <Select defaultValue="all">
            <SelectTrigger aria-label="Görünüm filtresi" id="demo-select">
              <SelectValue placeholder="Tüm durumlar" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tüm durumlar</SelectItem>
              <SelectItem value="open">Açık</SelectItem>
              <SelectItem value="done">Tamamlandı</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-xs leading-5 text-muted">
            Klavye ile açıp yön tuşlarıyla seçenekleri gezebilirsin.
          </p>
        </div>

        <div className="flex flex-wrap gap-3 sm:col-span-2">
          <Button type="submit">Form durumunu göster</Button>
          <Button
            onClick={() =>
              toast({
                description: "Bu bildirim yalnızca arayüz örneğidir.",
                title: "İşlem başarılı",
                tone: "success",
              })
            }
            type="button"
            variant="secondary"
          >
            Başarı bildirimi
          </Button>
          <Button
            onClick={() =>
              toast({
                description: "Örnek hata durumu; yeniden deneyebilirsin.",
                title: "Bir sorun oluştu",
                tone: "error",
              })
            }
            type="button"
            variant="outline"
          >
            Hata bildirimi
          </Button>
        </div>
      </form>

      <div className="border-t border-border pt-5">
        <Dialog onOpenChange={setDialogOpen} open={dialogOpen}>
          <DialogTrigger asChild>
            <Button type="button" variant="default">
              Dialog örneğini aç
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle className="text-lg font-semibold">Erişilebilir dialog</DialogTitle>
              <DialogDescription className="text-sm leading-6 text-muted">
                Escape ile kapatabilir, Tab ile dialog içindeki kontrollere geçebilirsin. Bu
                örnek hiçbir veriyi değiştirmez.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button onClick={() => setDialogOpen(false)} type="button" variant="secondary">
                Kapat
              </Button>
              <Button
                onClick={() => {
                  setDialogOpen(false);
                  toast({
                    title: "Önizleme onaylandı",
                    tone: "success",
                  });
                }}
                type="button"
              >
                Anladım
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}
