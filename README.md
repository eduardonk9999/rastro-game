# Rastro

Jogo de motos de luz em uma arena neon, com site, API e ranking.

## Rodar

Precisa do Node 22.12 ou mais novo.

```sh
npm install
npm run dev
```

Abra http://localhost:5173. Sem banco configurado, o ranking fica na memória e some quando a API reinicia.

## Partes

| Pasta | O que é | Em produção |
| --- | --- | --- |
| `web/` | Site e visual do jogo (Vite, Three.js) | `npm run build` gera arquivos estáticos em `web/dist` |
| `api/` | API em Node, só com o driver `pg` | `npm start` |
| `game/` | Regras do jogo, usadas pelo site e pela API | vai junto com os dois |

O site chama a API no mesmo endereço, em `/api`. Em produção, algum servidor web precisa entregar o site e repassar `/api` para a API.

## Configuração da API

| Variável | Padrão | Para que serve |
| --- | --- | --- |
| `PORT` | `8080` | Porta da API |
| `DATABASE_URL` | vazia (usa a memória) | PostgreSQL, como `postgres://usuario:senha@host:5432/banco`. As tabelas são criadas sozinhas |

## Rotas

| Rota | O que faz |
| --- | --- |
| `POST /api/matches` | Começa uma partida e sorteia a semente |
| `POST /api/matches/:id/finish` | Recebe `{ name, inputs }`, repete a partida e grava a pontuação |
| `GET /api/ranking` | As dez melhores partidas, uma por nome |
| `GET /healthz` | O processo está vivo |
| `GET /readyz` | A API consegue falar com o banco |

## Como o ranking evita trapaça

O site manda só os comandos do jogador, nunca a pontuação. As regras em `game/sim.js` são determinísticas, então a API repete a partida com a mesma semente e chega ao mesmo resultado. Isso impede pontuação inventada, mas não impede alguém de escrever um robô que jogue bem.

## Testes

`npm test` usa a memória. Para testar também no PostgreSQL, defina `TEST_DATABASE_URL`.
