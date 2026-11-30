import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { learnUrl, sourceSchema } from "../contracts.ts";
import type { Source } from "../contracts.ts";
import { hash } from "./blueprint.ts";
import { fetchSupplementary } from "./supplementary.ts";

const endpoint = new URL("https://learn.microsoft.com/api/mcp");
const options = { timeout: 25_000, maxTotalTimeout: 25_000 };
const searchResult = z.object({ results: z.array(z.object({
  contentUrl: z.string(), title: z.string(), content: z.string(),
})) });
type ToolList = Awaited<ReturnType<Client["listTools"]>>["tools"];
export type Document = { source: Source; markdown: string };
export type SearchHit = { url: string; title: string; excerpt: string };
export interface SourceProvider {
  search(query: string): Promise<SearchHit[]>;
  fetch(url: string): Promise<Document>;
  fetchCredential(url: string): Promise<Document>;
}

function sourced(url: string, title: string, markdown: string, retrievedVia: "learn-mcp" | "learn-credential-page"): Document {
  return {
    source: sourceSchema.parse({
      id: `learn-${hash(url).slice(0, 16)}`, url, title, publisher: "Microsoft Learn",
      retrievedVia, retrievedAt: new Date().toISOString(), digest: hash(markdown),
    }),
    markdown,
  };
}

function isTransient(error: unknown) {
  return error instanceof Error && /\b(?:429|502|503|504|timeout|timed out|fetch failed)\b/i.test(error.message);
}

export async function usingLearn<T>(run: (provider: SourceProvider) => Promise<T>): Promise<T> {
  let tools: ToolList | undefined;
  const client = new Client({ name: "exam-studio", version: "0.1.0" }, {
    listChanged: { tools: { onChanged: () => { tools = undefined; } } },
  });
  const transport = new StreamableHTTPClientTransport(endpoint, {
    fetch: (input, init) => fetch(input, {
      ...init,
      signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(27_000)]) : AbortSignal.timeout(27_000),
    }),
  });
  async function invoke(role: "search" | "fetch", value: string) {
    for (let attempt = 0; ; attempt++) {
      try {
        if (!tools) {
          const listed: ToolList = [];
          let cursor: string | undefined;
          do {
            const page = await client.listTools({ cursor }, options);
            listed.push(...page.tools);
            cursor = page.nextCursor;
          } while (cursor);
          tools = listed;
        }
        const candidates = tools.filter((tool) => {
          const label = tool.title ?? tool.annotations?.title ?? tool.name;
          const properties = Object.values(tool.inputSchema.properties ?? {});
          return new RegExp(role, "i").test(label) && !/code|sample/i.test(label)
            && properties.length === 1 && "type" in properties[0] && properties[0].type === "string";
        });
        if (candidates.length !== 1) throw new Error(`Could not resolve a single Microsoft Learn ${role} capability.`);
        const tool = candidates[0];
        const [argument] = Object.keys(tool.inputSchema.properties ?? {});
        const result = await client.callTool({ name: tool.name, arguments: { [argument]: value } }, undefined, options);
        const blocks = Array.isArray(result.content)
          ? result.content.filter((part) => part.type === "text").map((part) => part.text)
          : [];
        if (result.isError) throw new Error(blocks.join("\n") || `MCP ${role} tool failed.`);
        return { structured: result.structuredContent, text: blocks.join("\n\n") };
      } catch (error) {
        if (attempt > 0) throw error;
        const transient = isTransient(error);
        const contractChanged = error instanceof Error
          && /400|404|-32601|-32602|schema|capability|not found|unknown tool/i.test(error.message);
        if (!transient && !contractChanged) throw error;
        if (contractChanged) tools = undefined;
        console.warn(`Microsoft Learn ${role} failed; retrying once (${transient ? "transient error" : "tool contract refresh"}).`);
        await delay(750);
      }
    }
  }
  try {
    await client.connect(transport, options);
    return await run({
      async search(query) {
        const result = await invoke("search", query);
        const parsed = searchResult.parse(result.structured ?? JSON.parse(result.text));
        return parsed.results.flatMap(({ contentUrl, title, content }) => {
          const url = learnUrl.safeParse(contentUrl);
          return url.success ? [{ url: url.data, title, excerpt: content }] : [];
        });
      },
      async fetch(rawUrl) {
        const learn = learnUrl.safeParse(rawUrl);
        if (!learn.success) return fetchSupplementary(rawUrl);
        const url = learn.data;
        const { text } = await invoke("fetch", url);
        const title = text.match(/^# (.+)$/m)?.[1]?.trim();
        if (!title || /^(?:404|access denied|page not found|sign in)/i.test(title) || text.length < 200) {
          throw new Error(`Microsoft Learn did not return a usable document for ${url}.`);
        }
        return sourced(url, title, text, "learn-mcp");
      },
      async fetchCredential(rawUrl) {
        const url = learnUrl.parse(rawUrl);
        if (!new URL(url).pathname.startsWith("/en-us/credentials/certifications/")) {
          throw new Error("Expected an English Microsoft Learn credential page.");
        }
        // The MCP rendering can omit the scheduling section from credential pages.
        const response = await fetch(url, { signal: AbortSignal.timeout(25_000), redirect: "error" });
        if (!response.ok) throw new Error(`Microsoft Learn credential page returned HTTP ${response.status}: ${url}`);
        const html = await response.text();
        const title = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim();
        if (!title || !response.headers.get("content-type")?.includes("text/html")) {
          throw new Error(`Microsoft Learn did not return a credential HTML page: ${url}`);
        }
        const text = html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "");
        return sourced(url, title, text, "learn-credential-page");
      },
    });
  } finally {
    await client.close();
  }
}
