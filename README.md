# Gemini Media MCP

Servidor MCP remoto para ligar o Claude a ferramentas multimodais do Gemini.

## Ferramentas incluídas
- `gemini_criar_imagem`
- `gemini_analisar_imagem`
- `gemini_criar_voz`
- `gemini_criar_musica`
- `gemini_criar_video`

O servidor não faz programação de projetos: é focado em mídia. A geração depende dos modelos liberados para sua chave Google, região, limites e cobrança. O MCP não torna recursos pagos gratuitos.

## Implantação simplificada

Você precisa de:
1. Uma conta Cloudflare com Workers habilitado.
2. Uma chave Gemini API criada no Google AI Studio.
3. Subir estes arquivos para um repositório GitHub ou projeto Cloudflare Workers.

### Opção pelo terminal
Com Node.js instalado:

```bash
npm install
npx wrangler login
npx wrangler secret put GEMINI_API_KEY
npm run deploy
```

Quando o comando `secret put` pedir, cole sua chave Gemini. Não coloque a chave no código, no GitHub ou em mensagens.

O endereço final será parecido com:
`https://gemini-media-mcp.SEU-SUBDOMINIO.workers.dev/mcp`

Use o endereço real exibido pelo Cloudflare após o deploy.

## Conectar ao Claude
No Claude, abra as configurações de conectores / integrações MCP e adicione um servidor remoto com o endereço HTTPS terminado em `/mcp`. A disponibilidade da opção pode variar conforme o cliente e a conta Claude.

## Importante
- O código é um ponto de partida para implantação e teste; valide cada ferramenta com sua própria chave e modelos disponíveis.
- Vídeo e música podem exigir cobrança/acesso específico.
- A ferramenta de análise recebe imagem em base64. O cliente MCP precisa conseguir fornecer esse campo.
- Não compartilhe sua chave de API. Se ela vazar, revogue-a no Google AI Studio e crie outra.
