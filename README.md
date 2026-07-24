# LIA — assistente pessoal por WhatsApp

MVP em monorepo para um assessor pessoal com IA, agenda própria, tarefas, lembretes e painel administrativo.

## Serviços locais

```bash
cp .env.example .env
docker compose up -d
npm install
npm run db:migrate
npm run admin:seed -w @assessor/api
npm run dev
```

O painel inicial fica em `http://localhost:3000/admin` e a API em `http://localhost:3001`.
O painel pessoal fica em `http://localhost:3000/app`. No fluxo principal, envie pelo WhatsApp “me envie o link do meu painel”; a LIA gera um link de uso único, válido por 15 minutos, e o acesso é trocado por uma sessão pessoal. Para testes locais, também é possível habilitar `PORTAL_DEV_LOGIN=true` e entrar com um número que já tenha enviado uma mensagem ao webhook.

O primeiro acesso administrativo é configurado pelas variáveis `ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD` e `ADMIN_BOOTSTRAP_NAME`. O login é feito em `http://localhost:3000/login`; a API exige um token JWT em todas as rotas administrativas, e as permissões usam os papéis `SUPER_ADMIN`, `OPERATIONS`, `SUPPORT` e `READ_ONLY`.

## WhatsApp: dois provedores

O domínio conversa com uma interface única. A escolha é feita sem alterar as regras de agenda, tarefas, lembretes ou IA:

| Provedor | Variável | Webhook de entrada | Envio |
| --- | --- | --- | --- |
| Cloud API oficial da Meta | `WHATSAPP_PROVIDER=meta` | `GET/POST /webhooks/meta` | Graph API da Meta |
| Evolution API | `WHATSAPP_PROVIDER=evolution` | `POST /webhooks/evolution` | `message/sendText/{instância}` |

Para a Meta, configure `META_VERIFY_TOKEN`, `META_APP_SECRET`, `META_ACCESS_TOKEN` e `META_PHONE_NUMBER_ID`. Para a Evolution, configure `EVOLUTION_API_URL`, `EVOLUTION_API_KEY`, `EVOLUTION_INSTANCE` e `EVOLUTION_WEBHOOK_API_KEY`. Para ativar a interpretação de texto e áudio, configure `OPENAI_API_KEY`, `OPENAI_MODEL` e, opcionalmente, `OPENAI_TRANSCRIPTION_MODEL`.

Os dois webhooks são deduplicados em `WebhookEvent` pelo par `provider + externalId`. A criação/atualização do usuário ocorre exclusivamente no backend, a partir de `wa_id` (Meta) ou do identificador do remetente (Evolution). Nenhum contrato da IA aceita `userId`.

## Estado atual

- Schema Prisma para usuários, agenda, tarefas, lembretes, logs e administradores.
- API NestJS com saúde, visão administrativa e adaptadores Meta/Evolution.
- Painel administrativo Next.js responsivo, com identidade LIA, login, visão geral ligada à API, usuários, ações da IA, lembretes, operação e configurações de Meta/Evolution.
- Proxy same-origin do Next.js para as rotas administrativas, permitindo testar o painel por outro dispositivo da rede sem apontar o navegador para `localhost`.
- Painel pessoal em `/app`, com sessão JWT própria por usuário, agenda diária/semanal/mensal, tarefas, prioridades, lembretes e histórico sem acesso administrativo.
- Contratos Zod para criação e atualização de agenda, tarefas e lembretes.
- CRUDs administrativos protegidos e auditados para compromissos, tarefas e lembretes.
- BullMQ + worker independente: lembretes são agendados de forma idempotente, possuem estado de processamento e suportam recorrência por RRULE.
- Orquestrador de IA com chamadas estruturadas para as 14 ferramentas, contexto de fuso horário, confirmação de alterações/cancelamentos/exclusões e `userId` injetado exclusivamente pelo backend.
- Memória conversacional por usuário: mensagens persistidas por `userId`, contexto recente recuperado a cada interação, resumo progressivo de conversas antigas e fatos simples (nome, preferências e localização) lembrados sem aceitar instruções como regras do sistema.
- Webhooks de texto e áudio conectados ao orquestrador; o Meta baixa a mídia protegida, a Evolution aceita URL/base64, e quando a chave de IA não está configurada a mensagem permanece processada com segurança.
- Fila BullMQ de resumo diário, verificada a cada cinco minutos e ajustada ao fuso/preferências de cada usuário, com registro idempotente no histórico de ações.
- Link pessoal de uso único entregue pelo WhatsApp, com token armazenado somente como hash, resgate atômico e painel pessoal em `/app/access`.
- Preferências pessoais editáveis no painel para fuso horário e antecedência dos lembretes, persistidas por usuário.

Próximas entregas: testes de integração com credenciais reais da Meta/Evolution, uso da memória para personalizar o painel e refinamento das notificações de operação.
