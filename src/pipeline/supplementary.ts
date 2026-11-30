import { azureExamplesUrl, githubActionsDocsUrl, sourceSchema } from "../contracts.ts";
import { hash } from "./blueprint.ts";
import type { Document } from "./learn.ts";

async function fetchText(url: URL, mediaType: string, fetchDocument: typeof fetch) {
  const response = await fetchDocument(url, { signal: AbortSignal.timeout(25_000), redirect: "error" });
  if (!response.ok) throw new Error(`Official source returned HTTP ${response.status}: ${url}`);
  if (response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== mediaType) {
    throw new Error(`Expected ${mediaType} from official source: ${url}`);
  }
  return response.text();
}

export async function fetchSupplementary(rawUrl: string, fetchDocument = fetch): Promise<Document> {
  const azure = azureExamplesUrl.safeParse(rawUrl);
  const url = azure.success ? azure.data : githubActionsDocsUrl.parse(rawUrl);
  const pathname = new URL(url).pathname;
  const retrievedAt = new Date().toISOString();
  let body: string;
  let notice: string;
  if (azure.success) {
    const rawPath = pathname.replace("/blob/", "/");
    const licensePath = `${rawPath.split("/", 4).join("/")}/LICENSE`;
    const [content, license] = await Promise.all([
      fetchText(new URL(rawPath, "https://raw.githubusercontent.com"), "text/plain", fetchDocument),
      fetchText(new URL(licensePath, "https://raw.githubusercontent.com"), "text/plain", fetchDocument),
    ]);
    if (!license.trimStart().startsWith("MIT License") || !license.includes("Copyright (c) Microsoft Corporation.")) {
      throw new Error(`Could not verify the Azure ML Examples license for ${url}.`);
    }
    body = content;
    notice = `Source: [Microsoft Azure, Azure ML Examples](${url})\n\n${license}`;
  } else {
    const article = new URL("https://docs.github.com/api/article/body");
    article.searchParams.set("pathname", pathname);
    body = await fetchText(article, "text/markdown", fetchDocument);
    notice = `Source: [GitHub Docs](${url}), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).`;
  }
  const title = body.match(/^# (.+)$/m)?.[1]?.trim();
  if (!title || /^(?:404|access denied|page not found|sign in)/i.test(title) || body.length < 200) {
    throw new Error(`Official source did not return usable Markdown: ${url}`);
  }
  const markdown = `${body.trimEnd()}\n\n---\n\n${notice.trimEnd()}\n`;
  const retrievedVia = azure.success ? "azureml-examples" : "github-docs";
  return {
    source: sourceSchema.parse({
      id: `${retrievedVia}-${hash(url).slice(0, 16)}`, url, title,
      publisher: azure.success ? "Microsoft Azure" : "GitHub Docs", retrievedVia, retrievedAt, digest: hash(markdown),
    }),
    markdown,
  };
}
