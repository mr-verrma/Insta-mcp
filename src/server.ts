import express, { type Request, type Response, type NextFunction } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod/v4";

const GRAPH_VERSION = process.env.GRAPH_VERSION || "v21.0";
const ENABLE_WRITE_TOOLS = process.env.ENABLE_WRITE_TOOLS === "true";

type GraphParams = Record<string, string | number | boolean | undefined>;

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function graphUrl(path: string, params: GraphParams = {}): URL {
  const cleanedPath = path.replace(/^\/+/, "");
  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${cleanedPath}`);
  url.searchParams.set("access_token", requiredEnv("META_ACCESS_TOKEN"));

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      url.searchParams.set(key, String(value));
    }
  }

  return url;
}

async function graphRequest(
  method: "GET" | "POST",
  path: string,
  params: GraphParams = {},
): Promise<unknown> {
  const url = graphUrl(path, params);
  const response = await fetch(url, { method });
  const data = (await response.json()) as unknown;

  if (!response.ok) {
    throw new Error(JSON.stringify(data, null, 2));
  }

  return data;
}

async function graphGet(path: string, params: GraphParams = {}): Promise<unknown> {
  return graphRequest("GET", path, params);
}

async function graphPost(path: string, params: GraphParams = {}): Promise<unknown> {
  return graphRequest("POST", path, params);
}

function asJsonText(data: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

function getIgUserId(): string {
  return requiredEnv("IG_USER_ID");
}

function requireWriteToolsEnabled(): void {
  if (!ENABLE_WRITE_TOOLS) {
    throw new Error("Write tools are disabled. Set ENABLE_WRITE_TOOLS=true to allow publishing actions.");
  }
}

function createServer(): McpServer {
  const server = new McpServer({
    name: "instagram-manager",
    version: "1.0.0",
  });

  server.registerTool(
    "get_instagram_account",
    {
      title: "Get Instagram Account",
      description: "Get profile details for the connected Instagram business or creator account.",
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        openWorldHint: true,
      },
    },
    async () => {
      const data = await graphGet(getIgUserId(), {
        fields: "id,username,name,profile_picture_url,followers_count,follows_count,media_count",
      });

      return asJsonText(data);
    },
  );

  server.registerTool(
    "get_recent_instagram_posts",
    {
      title: "Get Recent Instagram Posts",
      description: "Get recent Instagram posts for the connected Instagram business or creator account.",
      inputSchema: {
        limit: z.number().int().min(1).max(25).default(10),
      },
      annotations: {
        readOnlyHint: true,
        openWorldHint: true,
      },
    },
    async ({ limit }) => {
      const data = await graphGet(`${getIgUserId()}/media`, {
        fields: "id,caption,media_type,media_url,permalink,timestamp,like_count,comments_count",
        limit,
      });

      return asJsonText(data);
    },
  );

  server.registerTool(
    "get_instagram_post_insights",
    {
      title: "Get Instagram Post Insights",
      description: "Get basic insights for an Instagram media object.",
      inputSchema: {
        media_id: z.string().min(1),
      },
      annotations: {
        readOnlyHint: true,
        openWorldHint: true,
      },
    },
    async ({ media_id }) => {
      const data = await graphGet(`${media_id}/insights`, {
        metric: "reach,likes,comments,shares,saved",
      });

      return asJsonText(data);
    },
  );

  server.registerTool(
    "get_instagram_post_comments",
    {
      title: "Get Instagram Post Comments",
      description: "Get recent comments for an Instagram media object.",
      inputSchema: {
        media_id: z.string().min(1),
        limit: z.number().int().min(1).max(50).default(25),
      },
      annotations: {
        readOnlyHint: true,
        openWorldHint: true,
      },
    },
    async ({ media_id, limit }) => {
      const data = await graphGet(`${media_id}/comments`, {
        fields: "id,text,username,timestamp,like_count,replies{id,text,username,timestamp}",
        limit,
      });

      return asJsonText(data);
    },
  );

  server.registerTool(
    "draft_caption",
    {
      title: "Draft Caption",
      description: "Create Instagram caption options without publishing anything.",
      inputSchema: {
        topic: z.string().min(1),
        tone: z.string().min(1).default("friendly and concise"),
        include_hashtags: z.boolean().default(true),
      },
      annotations: {
        readOnlyHint: true,
        openWorldHint: false,
      },
    },
    async ({ topic, tone, include_hashtags }) => {
      const hashtagLine = include_hashtags
        ? "\n\nHashtag ideas: #YourBrand #InstagramMarketing #ContentStrategy"
        : "";

      return {
        content: [
          {
            type: "text",
            text:
              `Draft caption (${tone}):\n\n` +
              `${topic}\n\n` +
              "Polished option:\n" +
              `Here's a ${tone} update about ${topic}. Keep it clear, useful, and easy to respond to.` +
              hashtagLine,
          },
        ],
      };
    },
  );

  server.registerTool(
    "draft_reply_to_comment",
    {
      title: "Draft Reply To Comment",
      description: "Draft a reply to a comment without posting it.",
      inputSchema: {
        comment_text: z.string().min(1),
        tone: z.string().min(1).default("warm and professional"),
      },
      annotations: {
        readOnlyHint: true,
        openWorldHint: false,
      },
    },
    async ({ comment_text, tone }) => {
      return {
        content: [
          {
            type: "text",
            text:
              `Draft reply (${tone}):\n\n` +
              `Thanks for sharing this. ${comment_text.length > 120 ? "I really appreciate the detail." : "I appreciate it."}`,
          },
        ],
      };
    },
  );

  server.registerTool(
    "create_instagram_image_post",
    {
      title: "Create Instagram Image Post",
      description:
        "Create and publish an Instagram image post. This is a write action and should only be used after explicit user confirmation.",
      inputSchema: {
        image_url: z.url(),
        caption: z.string().max(2200),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async ({ image_url, caption }) => {
      requireWriteToolsEnabled();

      const container = (await graphPost(`${getIgUserId()}/media`, {
        image_url,
        caption,
      })) as { id?: string };

      if (!container.id) {
        throw new Error(`Meta did not return a creation container id: ${JSON.stringify(container)}`);
      }

      const published = await graphPost(`${getIgUserId()}/media_publish`, {
        creation_id: container.id,
      });

      return asJsonText(published);
    },
  );

  return server;
}

function checkApiKey(req: Request, res: Response, next: NextFunction): void {
  const expected = process.env.APP_API_KEY;
  if (!expected) {
    next();
    return;
  }

  const header = req.header("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";

  if (token !== expected) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  next();
}

const app = express();
app.use(express.json({ limit: "1mb" }));

app.get("/healthz", (_req, res) => {
  res.json({
    ok: true,
    graphVersion: GRAPH_VERSION,
    hasMetaToken: Boolean(process.env.META_ACCESS_TOKEN),
    hasIgUserId: Boolean(process.env.IG_USER_ID),
    writeToolsEnabled: ENABLE_WRITE_TOOLS,
    authEnabled: Boolean(process.env.APP_API_KEY),
  });
});

app.post("/mcp", checkApiKey, async (req, res) => {
  const server = createServer();

  try {
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });

    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);

    res.on("close", () => {
      transport.close();
      server.close();
    });
  } catch (error) {
    console.error("Error handling MCP request:", error);

    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: {
          code: -32603,
          message: error instanceof Error ? error.message : "Internal server error",
        },
        id: null,
      });
    }
  }
});

app.get("/mcp", (_req, res) => {
  res.status(405).json({
    jsonrpc: "2.0",
    error: {
      code: -32000,
      message: "Method not allowed. Use POST for MCP requests.",
    },
    id: null,
  });
});

app.delete("/mcp", (_req, res) => {
  res.status(405).json({
    jsonrpc: "2.0",
    error: {
      code: -32000,
      message: "Method not allowed.",
    },
    id: null,
  });
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => {
  console.log(`Instagram MCP server running on port ${port}`);
  console.log(`MCP endpoint: http://localhost:${port}/mcp`);
});
