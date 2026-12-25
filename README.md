# NEURAL CORE — AI Command Center

Central de inteligência, monitoramento, comunicação e controle dos agentes do **Projeto Fábrica de Dinheiro**.
Cérebro 3D interativo onde cada região é um agente; cada evento real vira impulso, onda e indicador.

## Rodar (2 comandos)

Requisito: **Node.js 22.13+** (nada mais: sem Docker, sem banco externo).

```bash
npm run setup   # instala e compila a interface (1x)
npm start       # sobe tudo em http://127.0.0.1:7777
```

O terminal mostra o **token do operador** (cole na tela de acesso) e o **token de ingestão** (usado pelos agentes).
Sem servidor você ainda pode abrir a interface e rodar a **DEMO EXPERIENCE**.

Desenvolvimento da interface com recarga instantânea: `npm start` num terminal e `npm run dev` noutro (porta 5173).
Testes do backend: `npm test`.

## Arquitetura

```
agentes (SDK / HTTP / n8n / webhooks) ──► server/ (Node, zero dependências)
                                             ├─ padrão universal de eventos nc.event/1 (validação + máscara de dados pessoais)
                                             ├─ SQLite nativo (node:sqlite) — histórico de execução
                                             ├─ Server-Sent Events ──► interface em tempo real
                                             ├─ comandos + aprovações humanas (policy.json)
                                             ├─ CONNECT: integrações com credenciais cifradas (AES-256-GCM)
                                             └─ GUARDIAN: watchdog (inatividade, retry com backoff, diagnósticos)
client/ (React + TypeScript + Three.js puro + shaders GLSL, sem framework de UI)
sdk/neural-core.js — cliente pronto para agentes
```

Escolhas: Three.js puro em vez de React Three Fiber (menos camadas no loop de render), SSE em vez de WebSocket
(unidirecional, reconecta sozinho, sem dependência), SQLite embutido em vez de Supabase (grátis, local, zero config).
O servidor tem **zero dependências npm**: menos superfície de ataque e nada para atualizar.

## Modos

| Ambiente | O que mostra |
|---|---|
| NEURAL VIEW | Cérebro 3D: girar, zoom, mover, clicar numa região → painel completo do agente |
| NETWORK VIEW | Agentes, APIs, ferramentas, banco e serviços; arquitetura prevista vs tráfego real |
| LIVE FLOW | Projetos andando pelas raias dos agentes; cada transferência vira um arco |
| COMMUNICATION CENTER | Todos os eventos, filtros, registro completo, canais mais ativos |
| BUSINESS INTELLIGENCE | Leads, contatos, respostas, negociações, conversão, entregas, faturamento, custos, lucro, tempo médio |
| SYSTEM HEALTH | Heartbeats, integrações, latência, erros, recuperações, diagnóstico automático |
| COMMAND CENTER | Console (`pausar SALES`, `prioridade DEVELOPER alta`…), aprovações, auditoria |
| CONNECT | Adicionar/testar/ativar integrações sem código + guia para conectar agentes |
| DEMO EXPERIENCE | Jornada completa de um cliente fictício em 13 etapas, com câmera cinematográfica |

Atalhos: `1`–`8` trocam de ambiente, `F` tela cheia, `Esc` fecha painel. Na demo: `Espaço` pausa, `←/→` navegam.
Qualidade gráfica (Baixa/Média/Alta/Ultra), rotação, rótulos e "reduzir movimento" ficam na engrenagem.

**Regra de honestidade:** o modo REAL só mostra o que chegou de verdade. Agente que nunca enviou sinal aparece como
"NÃO CONECTADO" e o cérebro fica apagado. Dados da demo têm `demo:true`, ficam só no navegador e a tela inteira mostra a faixa SIMULAÇÃO.

## Padrão universal de eventos — `nc.event/1`

```json
{
  "id": "opcional (gerado)", "ts": "ISO 8601 (opcional)",
  "source": "SCOUT", "target": "OUTREACH", "type": "lead.found",
  "status": "ok | running | pending | retry | error", "duration_ms": 5200,
  "project_id": "lead-123", "result": "Padaria sem site · score 92",
  "error": { "code": "TIMEOUT", "message": "..." },
  "resources": { "tokens_in": 1200, "tokens_out": 300, "cost_usd": 0.01, "cpu_ms": 40, "mem_mb": 180, "api_calls": 3 },
  "model": "claude-sonnet-5-5", "value": 1200, "data": { }
}
```

Tipos que alimentam os indicadores automaticamente: `heartbeat`, `message`, `task.started|completed|failed`,
`lead.found|qualified|contacted`, `reply.received`, `deal.negotiating|won|lost`, `project.started`, `revision.requested`,
`site.delivered`, `payment.received` (value em R$), `cost.incurred` (value em R$), `approval.requested`. Lista completa: `GET /api/schema`.

E-mails, telefones, CPF e chaves são mascarados na entrada; campos com nomes sensíveis (`email`, `telefone`, `token`…) viram `[protegido]`.

## Conectar um agente

```bash
# heartbeat (a cada ~30s) — a resposta traz comandos pendentes
curl -X POST http://127.0.0.1:7777/api/agent/SCOUT/heartbeat -H "Authorization: Bearer $NC_INGEST_TOKEN" \
  -H "Content-Type: application/json" -d '{"status":"busy","current_task":"Varrendo mapa","model":"claude-haiku-5-5"}'
# evento
curl -X POST http://127.0.0.1:7777/api/events -H "Authorization: Bearer $NC_INGEST_TOKEN" \
  -H "Content-Type: application/json" -d '{"source":"SCOUT","target":"OUTREACH","type":"lead.found","project_id":"lead-1"}'
```

Ou use `sdk/neural-core.js` (heartbeat, tarefas cronometradas, comandos e `requestApproval`). Veja `sdk/README.md`.
Os agentes e regiões ficam em `server/config/agents.json`; limites de autorização em `server/config/policy.json`.

## API

| Rota | Auth | Uso |
|---|---|---|
| `POST /api/events` | ingestão | evento ou lista (até 500) |
| `POST /api/agent/:id/heartbeat` | ingestão | sinal de vida + recebe comandos |
| `GET /api/agent/:id/commands`, `POST …/:cmd/ack` | ingestão | fila de comandos |
| `POST /api/hooks/:integração` | própria (token/HMAC) | webhooks de entrada (universal, GitHub, WhatsApp) |
| `GET /api/stream` | operador | SSE em tempo real |
| `GET /api/agents`, `/api/agents/:id`, `/api/events`, `/api/metrics`, `/api/health`, `/api/diagnostics` | operador | leitura |
| `POST /api/commands`, `POST /api/commands/:id/approve|reject` | operador | comandos e aprovações |
| `/api/connect…` | operador | integrações |

## Segurança

- Servidor escuta só em `127.0.0.1` por padrão (`HOST=0.0.0.0` para rede local; para internet use um túnel HTTPS).
- Dois tokens separados: operador (interface) e ingestão (agentes). Comparação em tempo constante.
- Credenciais de integrações cifradas com AES-256-GCM; a API só devolve versões mascaradas.
- Webhooks do GitHub e da Meta validados por assinatura HMAC-SHA256.
- Limite de requisições por IP, corpo máximo 512 KB, CSP restritiva, sem path traversal.
- Ações críticas (parar, reiniciar, gastar, mensagem externa, publicar, deletar) **sempre** exigem aprovação humana.
