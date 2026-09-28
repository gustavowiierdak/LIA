# Contas de clientes da LIA

## Operação

1. Cliente abre `/app/register` e cadastra nome, e-mail, senha e fuso.
2. Ativa a assinatura em `/app/subscription` e abre o link seguro do Telegram.
3. O backend valida o remetente e consome o código (válido por 15 minutos).
4. A identidade do canal passa a apontar para a conta. O painel atualiza o vínculo automaticamente enquanto aguarda.
5. O webhook da Stripe controla a assinatura; o administrador pode suspender o acesso.

Novos clientes exigem `ACTIVE` e `accessUntil` futuro. Login e assinatura continuam acessíveis sem pagamento, mas IA, painel e notificações ficam bloqueados. Contas antigas preservam a regra anterior (`ACTIVE` ou `TRIAL` válido). Veja [configuração Stripe](stripe-onboarding.md) antes de abrir vendas. Lembretes bloqueados ficam pendentes e voltam à recuperação da fila após reativação.

## Identidade e memória

Cada cliente tem um único `User.id`; novos vínculos usam somente Telegram. Canais antigos foram preservados. Memória, histórico, tarefas, agenda e preferências usam esse identificador. A IA não o escolhe.

Contatos sem cadastro recebem instruções de registro e não consomem transcrição nem chamadas da IA. Usuários antigos com onboarding concluído mantêm acesso durante a migração. Renomear um novo contato no administrador não libera acesso.

Ao vincular um contato legado a uma conta nova, seus dados são movidos na mesma transação. A união de dois históricos já vinculados é recusada para evitar substituição de progresso ou preferências. Um canal de cliente cadastrado não pode ser transferido para outra conta pelo código.

## Sessão e proteção

- Sessão do cliente em cookie `HttpOnly`, `SameSite=Lax` e `Secure` em HTTPS; o navegador não guarda o JWT no localStorage.
- Senhas bcrypt; entrada limitada a 72 bytes para evitar truncamento.
- Limites de tentativas persistidos em Redis para login, cadastro e vínculo.
- Códigos armazenados como HMAC; emissão concorrente deixa um único código válido.
- Código de vínculo removido dos logs e do payload armazenado do webhook.
- Pausa de conta é consultada a cada requisição e invalida o acesso mesmo com JWT ainda válido.

O túnel ngrok aponta para a porta 3000; `/webhooks/*` preserva corpo e cabeçalhos de autenticação e encaminha à API na porta 3001. `PORTAL_PUBLIC_URL` precisa apontar para o frontend público.

## Verificação

`npm run test:onboarding` usa banco e filas temporários e substitui os envios externos. Cobre cadastro, login, isolamento, migração legada, deep link Telegram, bloqueio de segunda identidade, códigos expirados/reutilizados, bloqueio administrativo, teste expirado, limite Redis e entrega pelo worker antes/depois de reativar.

Checkout e webhook Stripe implementados, aguardando credenciais e teste sandbox. Ainda não estão implementadas verificação de e-mail e recuperação de senha por e-mail. Esta entrega não valida entrega real em aparelhos nem constitui auditoria de segurança de toda a aplicação.
