import { MessageCircle } from "lucide-react";
import { AssistantProfileForm } from "@/components/admin/assistant-profile-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function AdminPersonalityPage() {
  return (
    <>
      <div className="mb-7">
        <h1 className="font-display text-4xl font-medium tracking-[-0.045em] text-foreground">Personalidade da LIA</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">Ajuste o tom, as mensagens proativas e a assinatura que chegam pelo WhatsApp.</p>
      </div>
      <Card className="border-primary/35 ring-1 ring-primary/15">
        <CardHeader>
          <div className="flex items-start gap-3">
            <span className="grid size-10 place-items-center rounded-md bg-secondary text-primary"><MessageCircle className="size-5" aria-hidden="true" /></span>
            <div>
              <CardTitle>Comunicação com personalidade</CardTitle>
              <CardDescription className="mt-1 max-w-2xl leading-6">A LIA aplica estas preferências às conversas, lembretes e resumos. Dados pessoais, ferramentas e regras de segurança continuam sob controle do servidor.</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent><AssistantProfileForm /></CardContent>
      </Card>
    </>
  );
}
