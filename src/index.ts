import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

interface Env { GEMINI_API_KEY: string; }
type Part = { type?: string; text?: string; data?: string; mime_type?: string; uri?: string; url?: string; };
type Result = { output_text?: string; output_image?: Part; output_audio?: Part; output_video?: Part; steps?: Array<{type?: string; content?: Part[]}>; [key: string]: any };

async function gemini(env: Env, body: Record<string, unknown>): Promise<Result> {
  if (!env.GEMINI_API_KEY) throw new Error("Configure GEMINI_API_KEY em Workers > Settings > Variables and Secrets.");
  const r = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
    body: JSON.stringify(body)
  });
  const raw = await r.text();
  let data: any;
  try { data = JSON.parse(raw); } catch { data = { raw }; }
  if (!r.ok) throw new Error(`Gemini API ${r.status}: ${(data?.error?.message || raw).slice(0, 1300)}`);
  if (data.status === "failed") throw new Error(`Gemini falhou: ${JSON.stringify(data).slice(0, 1300)}`);
  return data;
}

function partOf(r: Result, kind: "image" | "audio" | "video"): Part | undefined {
  const direct = kind === "image" ? r.output_image : kind === "audio" ? r.output_audio : r.output_video;
  if (direct) return direct;
  for (const step of r.steps ?? []) {
    if (step.type === "model_output") {
      const p = step.content?.find(x => x.type === kind);
      if (p) return p;
    }
  }
  return undefined;
}

function outputText(r: Result): string {
  if (r.output_text) return r.output_text;
  const texts: string[] = [];
  for (const step of r.steps ?? []) {
    if (step.type === "model_output") for (const p of step.content ?? []) if (p.type === "text" && p.text) texts.push(p.text);
  }
  return texts.join("\n") || "O Gemini não retornou texto legível.";
}

function media(r: Result, kind: "image" | "audio" | "video") {
  const p = partOf(r, kind);
  if (!p) return { isError: true, content: [{ type: "text" as const, text: `A API não retornou ${kind}. Resposta: ${JSON.stringify(r).slice(0, 1800)}` }] };
  if (p.data && kind === "image") return { content: [{ type: "image" as const, data: p.data, mimeType: p.mime_type || "image/png" }] };
  if (p.data && kind === "audio") return { content: [{ type: "audio" as const, data: p.data, mimeType: p.mime_type || "audio/wav" }] };
  return { content: [{ type: "text" as const, text: `${kind} gerado. Referência retornada: ${p.uri || p.url || JSON.stringify(p).slice(0, 1200)}` }] };
}

function makeServer(env: Env) {
  const server = new McpServer({ name: "gemini-media-studio", version: "1.1.0" });

  server.registerTool("gemini_criar_imagem", {
    title: "Criar imagem",
    description: "Gera imagens para artes, cenários, personagens e referências visuais.",
    inputSchema: { prompt: z.string().min(3).max(12000), aspect_ratio: z.enum(["1:1","2:3","3:2","3:4","4:3","4:5","5:4","9:16","16:9","21:9"]).optional() }
  }, async ({ prompt, aspect_ratio }) => media(await gemini(env, {
    model: "gemini-3.1-flash-image", input: prompt, response_modalities: ["image"],
    ...(aspect_ratio ? { generation_config: { image_config: { aspect_ratio } } } : {})
  }), "image"));

  server.registerTool("gemini_editar_imagem", {
    title: "Editar imagem",
    description: "Edita uma imagem enviada em base64 conforme as instruções.",
    inputSchema: { image_base64: z.string().min(20).max(18000000), mime_type: z.enum(["image/png","image/jpeg","image/webp"]).default("image/png"), instruction: z.string().min(3).max(12000) }
  }, async ({ image_base64, mime_type, instruction }) => media(await gemini(env, {
    model: "gemini-3.1-flash-image",
    input: [{ type: "text", text: instruction }, { type: "image", data: image_base64, mime_type }],
    response_modalities: ["image"]
  }), "image"));

  server.registerTool("gemini_analisar_imagem", {
    title: "Analisar imagem",
    description: "Analisa uma imagem e responde perguntas sobre ela.",
    inputSchema: { image_base64: z.string().min(20).max(18000000), mime_type: z.enum(["image/png","image/jpeg","image/webp"]).default("image/png"), question: z.string().default("Descreva esta imagem com detalhes.") }
  }, async ({ image_base64, mime_type, question }) => {
    const r = await gemini(env, { model: "gemini-3.8-flash", input: [{ type: "text", text: question }, { type: "image", data: image_base64, mime_type }], response_modalities: ["text"] });
    return { content: [{ type: "text" as const, text: outputText(r).slice(0, 12000) }] };
  });

  server.registerTool("gemini_criar_voz", {
    title: "Criar voz e narração",
    description: "Gera narração falada a partir de texto. A disponibilidade do TTS depende da conta Google.",
    inputSchema: { text: z.string().min(1).max(8000), voice: z.string().default("Kore"), language: z.string().default("pt-BR"), style: z.string().optional() }
  }, async ({ text, voice, language, style }) => media(await gemini(env, {
    model: "gemini-3.8-flash-tts", input: style ? `${style}\n\n${text}` : text,
    response_modalities: ["audio"], speech_config: { voice, language }
  }), "audio"));

  server.registerTool("gemini_criar_musica", {
    title: "Criar música",
    description: "Gera clipes ou faixas musicais com Lyria. Pode haver limites, cobrança e restrições de acesso.",
    inputSchema: { prompt: z.string().min(3).max(8000), full_song: z.boolean().default(false) }
  }, async ({ prompt, full_song }) => media(await gemini(env, {
    model: full_song ? "lyria-3-pro-preview" : "lyria-3-clip-preview",
    input: prompt, response_modalities: ["audio"], store: false
  }), "audio"));

  server.registerTool("gemini_analisar_audio", {
    title: "Analisar áudio",
    description: "Transcreve, resume ou analisa áudio enviado em base64.",
    inputSchema: { audio_base64: z.string().min(20).max(18000000), mime_type: z.enum(["audio/mpeg","audio/mp3","audio/wav","audio/ogg","audio/mp4","audio/aac","audio/flac"]).default("audio/mpeg"), question: z.string().default("Transcreva e resuma este áudio.") }
  }, async ({ audio_base64, mime_type, question }) => {
    const r = await gemini(env, { model: "gemini-3.8-flash", input: [{ type: "text", text: question }, { type: "audio", data: audio_base64, mime_type }], response_modalities: ["text"] });
    return { content: [{ type: "text" as const, text: outputText(r).slice(0, 12000) }] };
  });

  server.registerTool("gemini_criar_video", {
    title: "Criar vídeo",
    description: "Solicita um vídeo curto ao Gemini Omni. A disponibilidade pode variar por conta e região.",
    inputSchema: { prompt: z.string().min(3).max(8000) }
  }, async ({ prompt }) => media(await gemini(env, {
    model: "gemini-omni-1.2-flash", input: prompt, response_modalities: ["video"]
  }), "video"));

  return server;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    if (url.pathname === "/" && request.method === "GET") {
      return new Response("Gemini Media MCP online. Endpoint: /mcp", { headers: { "content-type": "text/plain; charset=utf-8" } });
    }
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    return createMcpHandler(() => makeServer(env))(request, env, ctx);
  }
};
