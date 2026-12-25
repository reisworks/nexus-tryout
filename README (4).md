# SDK de agentes — NEURAL CORE

`neural-core.js` não tem dependências. Copie para o projeto do agente.

```js
import { NeuralCoreAgent } from './neural-core.js';
const scout = new NeuralCoreAgent({ url: 'http://localhost:7777', token: process.env.NC_INGEST_TOKEN, id: 'SCOUT', model: 'claude-haiku-5-5', tools: ['google-maps'] });
scout.onCommand(async (cmd) => { if (cmd.action === 'pause') { /* pausar */ } });
scout.start();
await scout.task('Varrer padarias', async () => {
  await scout.emit('lead.found', { target: 'OUTREACH', project_id: 'lead-42', result: 'Padaria sem site · score 92' });
});
```

## n8n
Use um nó **HTTP Request** (POST) para `/api/events` com header `Authorization: Bearer <token de ingestão>` e body no padrão nc.event/1, ou crie um **Webhook universal** no CONNECT e poste na URL gerada (o token já vai na URL).

## Python
```python
import requests
requests.post(f"{URL}/api/events", headers={"Authorization": f"Bearer {TOKEN}"},
              json={"source": "SALES", "target": "STRATEGIST", "type": "deal.won", "project_id": "lead-42", "value": 1200})
```
