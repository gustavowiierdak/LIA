UPDATE "InformationRoutine"
SET
  "type" = 'WEATHER',
  "status" = 'PAUSED',
  "updatedAt" = CURRENT_TIMESTAMP
WHERE "type" = 'NEWS'
  AND (
    "title" ~* '(previs(ã|a)o do tempo|atualiza(ç|c)(ã|a)o do tempo|clima di(á|a)rio|tempo di(á|a)rio)'
    OR COALESCE("prompt", '') ~* '(previs(ã|a)o do tempo|atualiza(ç|c)(ã|a)o do tempo|clima di(á|a)rio|tempo di(á|a)rio)'
  );
