import type { APIRoute } from "astro";
import { GITHUB_URL, SITE_TITLE } from "../consts";
import { defaultLang } from "../i18n";
import { getSortedDocs } from "../lib/docs";
import { docUrl, summary } from "../lib/llms";

export const GET: APIRoute = async ({ site }) => {
  const docs = await getSortedDocs(defaultLang);
  const links = docs.map(
    (doc) =>
      `- [${doc.data.title}](${docUrl(doc, docs, site!)}): ${doc.data.description}`,
  );

  return new Response(`# ${SITE_TITLE}

> ${summary}

## Docs

${links.join("\n")}

## Optional

- [All docs in one file](${new URL("llms-full.txt", site).href}): every page above as plain markdown
- [Source code](${GITHUB_URL}): firmware and site
`);
};
