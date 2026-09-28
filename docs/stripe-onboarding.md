# Cadastro, assinatura e Telegram

Entrada pública: `/app/register`. Após cadastrar, o cliente segue para `/app/subscription`.
Não há teste gratuito automático para novos clientes. Somente pagamento confirmado libera painel, IA, áudio, callbacks, resumos e lembretes. Login e página da assinatura continuam acessíveis para regularizar pagamento.

O botão de ativação abre `https://t.me/<bot>?start=lia_<codigo>`. O cliente toca em **Iniciar**. O backend consome um código temporário e de uso único; não recebe userId da IA. Novos vínculos são exclusivos do Telegram. Contas e canais legados foram preservados; contas comerciais anteriores têm `paymentRequired=false` explicitamente. Migrá-las para cobrança deve ser uma decisão administrativa separada.

## Configuração Stripe (ainda necessária antes de vender)

No ambiente do backend, configurar:

- `STRIPE_SECRET_KEY`: chave secreta, primeiro do ambiente de teste.
- `STRIPE_WEBHOOK_SECRET`: segredo `whsec_...` do endpoint.
- `STRIPE_PRICE_ID`: preço recorrente de um produto LIA, `price_...`. Valor e periodicidade são definidos na Stripe; não no navegador.
- `PORTAL_PUBLIC_URL`: URL pública HTTPS do site, sem `/app`.

Cadastrar o endpoint `https://<url-publica>/webhooks/stripe` na Stripe. O túnel precisa encaminhar para o frontend na porta 3000, que encaminha o corpo bruto para a API.

Eventos: `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, `customer.subscription.deleted`, `charge.refunded`, `charge.dispute.created`.

Habilitar o Customer Portal da Stripe para atualizar cartão, consultar faturas e cancelar ao fim do período. Cancelamento ao fim do período mantém acesso enquanto a assinatura está ativa e paga; cancelamento imediato revoga. Estorno integral e disputa suspendem para revisão manual; estornos parciais não revogam automaticamente. Não reativar disputas automaticamente.

Não cadastrar trials/cuponagem gratuita se a política comercial exigir pagamento. O site não oferece trial. A Stripe define impostos, meios de pagamento, preço e política do portal; revisar essas configurações antes de produção.

## Segurança e operação

Checkout usa preço do servidor, customer da conta autenticada e chave de idempotência. Não recebe valores, customer ou userId do navegador. Webhook valida assinatura no corpo bruto, deduplica evento e consulta estado atual da assinatura na Stripe para tolerar entregas fora de ordem. Apenas a assinatura do checkout atual pode liberar a conta. Redirect de sucesso não libera acesso.

Credenciais nunca chegam ao frontend. Sem configuração completa, checkout retorna indisponível e cadastro continua bloqueado. O acesso expira pelo `accessUntil` mesmo que um webhook não chegue.

Teste: `npm run test:billing` (Stripe simulada com assinatura criptográfica real e PostgreSQL isolado) e `npm run test:onboarding` (memória, vínculos, painel, worker). Ainda é obrigatório validar uma compra em sandbox Stripe e uma ativação real no Telegram antes de abrir vendas. Também preparar domínio estável, SMTP/recuperação de senha, backups, monitoramento e páginas comerciais/privacidade.

Bloqueio de produção: auditoria `npm audit --omit=dev` em 26/09/2026 apontou 10 vulnerabilidades (1 crítica, 8 altas, 1 moderada), incluindo Next.js. Atualizar dependências e repetir build/testes antes de comercializar. Essa atualização não foi misturada com a integração de cobrança.

Referências: https://docs.stripe.com/billing/subscriptions/webhooks e https://docs.stripe.com/api/checkout/sessions/create
