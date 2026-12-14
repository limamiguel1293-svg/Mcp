import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createMcpHandler } from "agents/mcp";
import { z } from "zod";

interface Env {
  GEMINI_API_KEY: string;
}

function serverFor(env: Env) {
  const server = new McpServer({
    name: "gemini-media-studio",
    version: "1.0.0"
  });

  async function interactions(body: Record<string, unknown>) {
    if (!env.GEMINI_API_KEY) {
      throw new Error("GEMINI_API_KEY não foi configurada nos Secrets do Cloudflare.");
    }
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/interactions?key=${encodeURIComponent(env.GEMINI_API_KEY)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      }
    );
    const raw = await response.text();
    if (!response.ok) {
      throw new Error(`Gemini API (${response.status}): ${raw.slice(0, 1200)}`);
    }
    return JSON.parse(raw) as Record<string, any>;
  }

  function mediaResult(result: Record<string, any>, kind: "image" | "audio" | "video") {
    const output = kind === "image" ? result.output_image :
                   kind === "audio" ? result.output_audio : result.output_video;
    if (!output) {
      return { content: [{ type: "text" as const, text: `A API respondeu, mas não retornou mídia no campo esperado. Resposta: ${JSON.stringify(result).slice(0, 3000)}` }] };
    }
    if (kind === "image" && output.data) {
      return { content: [{ type: "image" as const, data: output.data, mimeType: output.mime_type || "image/png" }] };
    }
    if (kind === "audio" && output.data) {
      return { content: [{ type: "audio" as const, data: output.data, mimeType: output.mime_type || "audio/mpeg" }] };
    }
    const uri = output.uri || output.url;
    if (uri) {
      return { content: [{ type: "text" as const, text: `Mídia gerada. Link retornado pelo Google: ${uri}` }] };
    }
    if (output.data) {
      return { content: [{ type: "text" as const, text: `Mídia gerada em base64 (${output.mime_type || "tipo não informado"}). O modelo retornou dados binários, mas sem URL pública.` }] };
    }
    return { content: [{ type: "text" as const, text: JSON.stringify(output).slice(0, 3000) }] };
  }

  server.registerTool(
    "gemini_criar_imagem",
    {
      title: "Criar imagem",
      description: "Gera uma imagem a partir de uma descrição. Útil para artes, cenários, personagens e referências visuais.",
      inputSchema: { prompt: z.string().min(3), model: z.string().optional() }
    },
    async ({ prompt, model }) => {
      const result = await interactions({
        model: model || "gemini-3.1-flash-image",
        input: prompt,
        response_format: [{ type: "image" }]
      });
      return mediaResult(result, "image");
    }
  );

  server.registerTool(
    "gemini_analisar_imagem",
    {
      title: "Analisar imagem",
      description: "Analisa uma imagem enviada como base64 e responde a uma pergunta sobre ela.",
      inputSchema: {
        image_base64: z.string().min(20).describe("Imagem codificada em base64, sem prefixo data:"),
        mime_type: z.enum(["image/png", "image/jpeg", "image/webp"]).default("image/png"),
        question: z.string().default("Descreva esta imagem com detalhes.")
      }
    },
    async ({ image_base64, mime_type, question }) => {
      const result = await interactions({
        model: "gemini-3.8-flash",
        input: [
          { type: "image", data: image_base64, mime_type },
          { type: "text", text: question }
        ]
      });
      const text = result.output_text || result.output?.map((x: any) => x.text || "").join("\n") || JSON.stringify(result);
      return { content: [{ type: "text" as const, text: String(text).slice(0, 12000) }] };
    }
  );

  server.registerTool(
    "gemini_criar_voz",
    {
      title: "Criar voz / narração",
      description: "Gera fala ou narração a partir de texto. A disponibilidade do modelo pode depender da conta e da região.",
      inputSchema: {
        text: z.string().min(1),
        voice: z.string().default("Kore"),
        style: z.string().optional()
      }
    },
    async ({ text, voice, style }) => {
      const prompt = `${style ? style + " " : ""}Leia o texto a seguir em voz alta: ${text}`;
      const result = await interactions({
        model: "gemini-3.8-flash-tts",
        input: prompt,
        response_format: { type: "audio" },
        generation_config: {
          speech_config: {
            voice_config: { prebuilt_voice_config: { voice_name: voice } }
          }
        }
      });
      return mediaResult(result, "audio");
    }
  );

  server.registerTool(
    "gemini_criar_musica",
    {
      title: "Criar música",
      description: "Solicita uma faixa musical ao modelo Lyria. Pode exigir acesso habilitado e cobrança na conta Google.",
      inputSchema: {
        prompt: z.string().min(3),
        model: z.string().default("lyria-3.5-pro-preview")
      }
    },
    async ({ prompt, model }) => {
      const result = await interactions({
        model,
        input: prompt,
        response_format: { type: "audio" }
      });
      return mediaResult(result, "audio");
    }
  );

  server.registerTool(
    "gemini_criar_video",
    {
      title: "Criar vídeo",
      description: "Gera um vídeo curto a partir de uma descrição. A geração de vídeo pode exigir plano pago e disponibilidade do modelo.",
      inputSchema: {
        prompt: z.string().min(3),
        resolution: z.enum(["360p", "720p", "1080p", "4k"]).default("720p")
      }
    },
    async ({ prompt, resolution }) => {
      const result = await interactions({
        model: "gemini-omni-1.2-flash",
        input: prompt,
        response_format: { type: "video", resolution, delivery: "uri" }
      });
      return mediaResult(result, "video");
    }
  );

  return server;
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    if (new URL(request.url).pathname === "/") {
      return new Response("Gemini Media MCP está online. Endpoint MCP: /mcp", {
        headers: { "content-type": "text/plain; charset=utf-8" }
      });
    }
    return createMcpHandler(() => serverFor(env))(request, env, ctx);
  }
};
