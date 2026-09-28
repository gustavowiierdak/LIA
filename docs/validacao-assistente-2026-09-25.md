# Validação da LIA — 25/09/2026

## Problemas encontrados e corrigidos

- O fluxo de rotinas ignorava intervalos inferiores a cinco minutos. O pedido de um minuto acabava na interpretação livre do modelo, que, na conversa analisada, criou apenas um aviso diário às 08h, com término no mesmo dia.
- A rotina agora aceita um minuto, pergunta somente pelo término quando necessário e entende uma janela diária como “todos os dias das 08 às 18”.
- A fila agora recebe a próxima ocorrência depois de a transação do banco confirmar sua criação. Uma recuperação periódica cobre falhas de enfileiramento.
- Recorrências preservam o início original, respeitam COUNT/UNTIL e não reproduzem uma avalanche de horários perdidos após indisponibilidade.
- A IA podia tentar excluir uma tarefa com um identificador inventado em vez de consultá-la. O fluxo orienta a consulta e recupera a busca após erro de identificador, mantendo a confirmação obrigatória.
- “Sim” fora de uma confirmação administrativa pendente volta para a conversa, em vez de receber automaticamente um erro de confirmação inexistente.

## Resultados

Na rodada completa após os ajustes, **19 de 19 cenários conversacionais passaram**, usando o modelo configurado no painel:

- Criar várias tarefas, listar, concluir e excluir com confirmação.
- Agendar em linguagem natural e no fuso correto, detectar conflitos, alterar e cancelar com confirmação.
- Consultar a agenda, organizar o dia e combinar tarefa e compromisso no mesmo pedido.
- Recuperar preferências da memória e pedir apenas o horário ausente.
- Criar rotina de um minuto em duas mensagens e rotina futura com duração delimitada.
- Criar alertas persistentes e confirmar cada ocorrência sem duplicar ações.
- Interpretar “sim” sem quebrar a conversa quando não há alteração aguardando autorização.

**11 verificações de recorrência passaram:** abertura e fechamento de janela diária, virada do dia, janela noturna, validação, COUNT, UNTIL e retomada sem avalanche de atrasados.

O teste de entrega usa PostgreSQL, Redis, BullMQ e o worker reais, em schema e filas temporários. Apenas a rede do Telegram é simulada; nenhuma mensagem fictícia é enviada à conta do usuário. Inclui conversa de criação, webhook repetido, avisos espaçados por um minuto, botão, confirmação, edição da mensagem, cancelamento da repetição e isolamento entre usuários.

**Resultado: passou.** O worker entregou três avisos de água espaçados por um minuto e não deixou próxima ocorrência depois do término. O alerta com botão repetiu uma vez, foi confirmado, teve a mensagem editada e não repetiu novamente durante a observação. O callback duplicado não repetiu a ação; outro usuário não conseguiu confirmar o alerta.

O teste de áudio usa voz sintética em português e transcrição OpenAI real. Uma primeira tentativa não criou a tarefa; a repetição com o mesmo áudio criou “Revisar meu contrato”. Isso não permite garantir confiabilidade com qualquer gravação: ainda é necessário testar áudios reais, ruído e ambiguidades.

## Exemplo da conversa validada

**Pessoa:** me lembre de beber agua de 1 em um minuto

**LIA:** Claro! Até que horas você quer receber os lembretes para **beber agua** hoje?

**Pessoa:** todos os dias das 08 as 18

**LIA:** Lembrete criado! Repetição: a cada 1 minuto, todos os dias das 08:00 às 18:00. A confirmação também informa a data e o horário do primeiro aviso futuro.

## Ambiente e limites

- API e painel locais responderam HTTP 200 após reiniciar com as correções.
- PostgreSQL e Redis estavam saudáveis.
- O endereço público do ngrok respondeu ao health check.
- Telegram informou webhook registrado em `/webhooks/telegram`, sem atualizações pendentes nem último erro informado.
- A entrega final em um aparelho real não foi exercitada por essa suíte. Ela valida a lógica e o conteúdo enviado ao transporte, não a exibição ou notificação no celular.
- Não foram certificados todos os fluxos da Meta/Evolution, todas as telas do painel ou equivalência completa com outro produto. O comportamento do modelo continua sendo probabilístico.
- Lembretes antigos já encerrados não são recriados automaticamente, para evitar reativar avisos indesejados. Novos pedidos usam o fluxo corrigido.

Os comandos reproduzíveis estão na seção “Validação da assistente” do README.
