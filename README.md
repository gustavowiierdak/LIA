# LIA — assistente pessoal por WhatsApp e Telegram

MVP em monorepo para um assessor pessoal com IA, agenda própria, tarefas, lembretes e painel administrativo, acessível por WhatsApp e Telegram.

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
O painel pessoal fica em `http://localhost:3000/app`. Novos clientes criam uma conta em `/app/register`, recebem um código de uso único e enviam `VINCULAR CODIGO` no WhatsApp ou Telegram. Só depois do vínculo o canal passa a acessar a IA, a agenda e a memória daquela conta. O login posterior usa e-mail e senha em `/app/login`. Para testes locais de usuários legados, ainda é possível habilitar `PORTAL_DEV_LOGIN=true`.

Defina `PORTAL_PUBLIC_URL` com o endereço HTTPS público do frontend e `CUSTOMER_TRIAL_DAYS` com a duração do período de teste (14 por padrão). Códigos de vínculo expiram em 15 minutos, são armazenados apenas como HMAC e aceitam um único uso.

O primeiro acesso administrativo é configurado pelas variáveis `ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD` e `ADMIN_BOOTSTRAP_NAME`. O login é feito em `http://localhost:3000/login`; a API exige um token JWT em todas as rotas administrativas, e as permissões usam os papéis `SUPER_ADMIN`, `OPERATIONS`, `SUPPORT` e `READ_ONLY`.

## Canais de mensagens

O domínio conversa com uma interface única. A escolha é feita sem alterar as regras de agenda, tarefas, lembretes ou IA:

| Provedor | Variável | Webhook de entrada | Envio |
| --- | --- | --- | --- |
| Cloud API oficial da Meta | `WHATSAPP_PROVIDER=meta` | `GET/POST /webhooks/meta` | Graph API da Meta |
| Evolution API | `WHATSAPP_PROVIDER=evolution` | `POST /webhooks/evolution` | `message/sendText/{instância}` |
| Telegram Bot API | independente | `POST /webhooks/telegram` | `sendMessage` |

Para a Meta, configure `META_VERIFY_TOKEN`, `META_APP_SECRET`, `META_ACCESS_TOKEN` e `META_PHONE_NUMBER_ID`. Para a Evolution, configure `EVOLUTION_API_URL`, `EVOLUTION_API_KEY`, `EVOLUTION_INSTANCE` e `EVOLUTION_WEBHOOK_API_KEY`. Para o Telegram, crie o bot no `@BotFather` e configure `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` e `TELEGRAM_WEBHOOK_URL`; o painel também consegue salvar essas credenciais, testar o bot e registrar o webhook. Para ativar a interpretação de texto e áudio, configure `OPENAI_API_KEY`, `OPENAI_MODEL` e, opcionalmente, `OPENAI_TRANSCRIPTION_MODEL`.

Todos os webhooks são deduplicados em `WebhookEvent` pelo par `provider + externalId`. A criação/atualização do usuário ocorre exclusivamente no backend, a partir de `wa_id` (Meta), do identificador do remetente (Evolution) ou de `from.id` e `chat.id` em conversa privada (Telegram). Nenhum contrato da IA aceita `userId`.

## Estado atual

- Schema Prisma para usuários, agenda, tarefas, lembretes, logs e administradores.
- API NestJS com saúde, visão administrativa e adaptadores Meta/Evolution/Telegram.
- Painel administrativo Next.js responsivo, com identidade LIA, login, visão geral ligada à API, usuários, ações da IA, lembretes, operação e configurações de Meta/Evolution/Telegram.
- Proxy same-origin do Next.js para as rotas administrativas, permitindo testar o painel por outro dispositivo da rede sem apontar o navegador para `localhost`.
- Painel pessoal em `/app`, com sessão JWT própria por usuário, agenda diária/semanal/mensal, tarefas, prioridades, lembretes e histórico sem acesso administrativo.
- Contratos Zod para criação e atualização de agenda, tarefas e lembretes.
- CRUDs administrativos protegidos e auditados para compromissos, tarefas e lembretes.
- BullMQ + worker independente: lembretes são agendados de forma idempotente, possuem estado de processamento e suportam recorrência por RRULE.
- Orquestrador de IA com chamadas estruturadas para as 14 ferramentas, contexto de fuso horário, confirmação de alterações/cancelamentos/exclusões e `userId` injetado exclusivamente pelo backend.
- Memória conversacional por usuário: mensagens persistidas por `userId`, contexto recente recuperado a cada interação, resumo progressivo de conversas antigas e fatos simples (nome, preferências e localização) lembrados sem aceitar instruções como regras do sistema.
- Webhooks de texto e áudio conectados ao orquestrador; o Meta baixa a mídia protegida, a Evolution aceita URL/base64 e o Telegram usa `getFile`; quando a chave de IA não está configurada, a mensagem permanece processada com segurança.
- Fila BullMQ de resumo diário, verificada a cada cinco minutos e ajustada ao fuso/preferências de cada usuário, com registro idempotente no histórico de ações.
- Cadastro comercial com e-mail, senha protegida por bcrypt, estados de conta (`TRIAL`, `ACTIVE`, `PAST_DUE`, `SUSPENDED`, `CANCELLED`) e vínculo seguro de WhatsApp/Telegram por código temporário.
- Contatos desconhecidos não acessam a IA antes de cadastrar e vincular a conta; clientes legados continuam compatíveis durante a migração.
- Link pessoal de uso único entregue pelo chat, com token armazenado somente como hash, resgate atômico e painel pessoal em `/app/access`.
- Preferências pessoais editáveis no painel para fuso horário e antecedência dos lembretes, persistidas por usuário.

O fluxo comercial, as regras de acesso e o roteiro de verificação estão em [Contas de clientes](docs/customer-onboarding.md). A situação da assinatura é gerenciada manualmente em `/admin/users`; cobrança automática e verificação/recuperação de e-mail ainda não foram implementadas.

## Validação da assistente

Com `DATABASE_URL`, `REDIS_URL` e a chave de cifragem carregados no ambiente:

```bash
npm run build -w @assessor/contracts
npm run test:routines
npm run test:routines:changes
npm run test:onboarding
LIA_ASSISTANT_E2E=1 npm run test:assistant
LIA_ASSISTANT_E2E=1 npm run test:assistant:delivery
```

Os testes conversacionais usam o modelo e a personalidade configurados no painel e consomem tokens. Criam um schema PostgreSQL temporário e um prefixo Redis exclusivo, apagados ao terminar; não alteram a agenda dos usuários. O teste de entrega percorre o recebimento de mensagens, banco, fila, worker, serialização Telegram, botão e callback. Aguarda três minutos reais e simula apenas a rede do Telegram: não demonstra recebimento em um celular. `LIA_TEST_AUDIO_PATH=/caminho/gravacao.wav` também testa transcrição real de um áudio dizendo “Crie a tarefa revisar meu contrato”.

Rotinas aceitam intervalos a partir de um minuto. Sem término, a LIA pergunta somente até quando. “Todos os dias das 8h às 18h” cria uma janela diária no fuso do usuário, incluindo o último horário quando coincide com o intervalo. Essas janelas são armazenadas em `recurrenceRule` com o formato interno versionado `LIA_DAILY_V1:`; recorrências comuns continuam usando RRULE com DTSTART fixo. A recuperação periódica da fila evita perder o próximo aviso após falhas de enfileiramento e pula ocorrências antigas, sem reenviar toda a sequência atrasada.

`BULLMQ_PREFIX` deve ser igual na API e no worker (padrão `bull`). Os testes o definem automaticamente para isolar todas as filas.

### Botões de lembretes no Telegram

Os avisos recorrentes também recebem teclado inline, inclusive em rotinas já existentes:

- **Já bebi / Já fiz / Já fui:** confirma somente a ocorrência, registra a conclusão e remove os botões daquele aviso. Não cancela a rotina.
- **Ainda não:** registra a resposta e mantém os botões disponíveis. A rotina continua na frequência original, sem abrir uma segunda fila de repetições.
- **Pular este aviso:** encerra só aquela ocorrência. Não cancela os próximos horários.

Lembretes únicos mantêm a repetição até confirmar ou pular. O callback valida remetente, chat e dono do lembrete; avisos futuros e botões de ocorrências encerradas não permitem novas conclusões. Os eventos são auditados e callbacks repetidos são tratados sem repetir a ação. Mensagens enviadas antes da atualização não recebem botões retroativamente.

Implementação com teclado inline, estilos de botão, `answerCallbackQuery` e `editMessageText`, seguindo a [API oficial do Telegram](https://core.telegram.org/bots/api#inlinekeyboardbutton). Não são usados recursos sem relação com esses lembretes, como pagamento, login ou compartilhamento de contato.
