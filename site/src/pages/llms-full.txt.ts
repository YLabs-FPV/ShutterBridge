import type { APIRoute } from "astro";
import { SITE_TITLE } from "../consts";
import { defaultLang } from "../i18n";
import { getSortedDocs } from "../lib/docs";
import { docUrl, summary, toMarkdown } from "../lib/llms";

export const GET: APIRoute = async ({ site }) => {
  const docs = await getSortedDocs(defaultLang);
  const pages = docs.map(
    (doc) => `## ${doc.data.title}

Source: ${docUrl(doc, docs, site!)}

${toMarkdown(doc, docs, site!)}`,
  );

  return new Response(`# ${SITE_TITLE}

> ${summary}

${pages.join("\n\n")}
`);
};
