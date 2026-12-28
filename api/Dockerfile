# A imagem de partida: o Node na versão 22
FROM node:22-alpine

# A pasta de trabalho dentro da imagem
WORKDIR /app

# Primeiro, só os dois arquivos que listam as dependências
COPY package.json package-lock.json ./

# Instala exatamente o que está no package-lock.json
RUN npm ci --omit=dev

# Depois, o código: as duas pastas que a API usa (veja o README)
COPY api ./api
COPY game ./game

# Informa a porta em que a API escuta
EXPOSE 8080

# O comando que inicia a API (procure em "scripts" no package.json)
USER node
CMD ["node", "api/server.js"]
