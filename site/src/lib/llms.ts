import {
  BOARDS,
  CAMERAS,
  FEATURE_SUPPORT,
  GITHUB_URL,
  TESTED_ON,
  type Support,
} from "../consts";
import { defaultLang, useData, useTranslations } from "../i18n";
import { docHref, type DocEntry } from "./docs";

const t = useTranslations(defaultLang);
const d = useData(defaultLang);

export const summary = t("site.description");

export function docUrl(entry: DocEntry, docs: DocEntry[], site: URL): string {
  return new URL(docHref(defaultLang, entry.id, docs), site).href;
}

function table(head: string[], rows: string[][]): string {
  return [head, head.map(() => "---"), ...rows]
    .map((row) => `| ${row.join(" | ")} |`)
    .join("\n");
}

function cameraMatrix(): string {
  const notes = d<string[]>("compat.cameraNotes");
  const features = d<string[]>("compat.featureLabels");
  const support: Record<Support, string> = {
    yes: t("compat.legendSupported"),
    partial: t("compat.legendPartial"),
    no: t("compat.legendUnsupported"),
    untested: t("compat.legendUntested"),
  };
  const cameras = CAMERAS.map(
    (cam, i) => `- **${cam.name}** (${cam.tag}): ${notes[i]}`,
  ).join("\n");
  const matrix = table(
    [t("compat.featureHeader"), ...d<string[]>("compat.columns")],
    FEATURE_SUPPORT.map((f, i) => [
      features[i],
      support[f.osmoNano],
      support[f.action],
      support[f.gopro],
    ]),
  );
  return `${cameras}\n\n${matrix}`;
}

function hardwareTable(): string {
  const results = d<Record<string, string>>("compat.hardware.results");
  const by = d<Record<string, string>>("compat.hardware.by");
  const rows = TESTED_ON.map((row) => [
    row.camera,
    row.backend,
    results[row.result],
    by[row.by],
  ]);
  return `${table(d<string[]>("compat.hardware.columns"), rows)}\n\n${t("compat.hardware.note")}`;
}

// Same order as led.states; the page shows these only as dot colours.
const RGB_COLOURS = ["Green", "Red", "Amber", "Blue", "Violet"];

function ledStates(variant: string): string {
  return d<{ label: string; pattern: string; meaning: string }[]>(
    variant === "mono" ? "led.statesMono" : "led.states",
  )
    .map((s, i) => {
      const colour = variant === "mono" ? s.pattern : RGB_COLOURS[i];
      const look = [...new Set([colour, s.pattern])].join(", ");
      return `- **${s.label}** (${look}): ${s.meaning}`;
    })
    .join("\n");
}

function attr(attrs: string, name: string): string {
  return attrs.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? "";
}

function admonition(_: string, attrs: string, body: string): string {
  const title =
    attr(attrs, "title") || t(`admonition.${attr(attrs, "type") || "note"}`);
  const text = body.trim().replace(/^[ \t]+/gm, "");
  return `**${title}**\n\n${text}`.replace(/^/gm, "> ");
}

// Turns a doc's MDX source into plain markdown with absolute URLs.
export function toMarkdown(
  entry: DocEntry,
  docs: DocEntry[],
  site: URL,
): string {
  const pages = new Map(
    docs.map((doc) => [
      `/docs/${doc.id.split("/").slice(1).join("/")}`,
      docUrl(doc, docs, site),
    ]),
  );
  const absolute = (path: string) => {
    const [base, hash] = path.split("#");
    const url =
      pages.get(base) ??
      new URL(base === "/flash" ? `/${defaultLang}/flash` : base, site).href;
    return hash ? `${url}#${hash}` : url;
  };

  const markdown = (entry.body ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/^import .*\n/gm, "")
    .replace(/<div class=[\s\S]*?<\/div>\n/g, "")
    .replace(
      /\{BOARDS\["([^"]+)"\]\.(name|chip)\}/g,
      (_, id, key: "name" | "chip") => BOARDS[id][key]!,
    )
    .replace(/<img\s[^>]*?\/>\n/g, "")
    .replace(/<hr \/>\n/g, "")
    .replace(/<CameraMatrix \/>/g, cameraMatrix)
    .replace(/<HardwareTable \/>/g, hardwareTable)
    .replace(/<LedStatus variant="(\w+)" \/>/g, (_, variant) =>
      ledStates(variant),
    )
    .replace(
      /<ThemedImage\s([\s\S]*?)\/>/g,
      (_, attrs) => `![${attr(attrs, "alt")}](${attr(attrs, "lightSrc")})`,
    )
    .replace(
      /<a\s+href=\{`?(?:\$\{)?GITHUB_URL\}?([^`}]*)`?\}>([\s\S]*?)<\/a>/g,
      (_, path, text) => `[${text.replace(/\s+/g, " ")}](${GITHUB_URL}${path})`,
    )
    .replace(/<Admonition\b([^>]*)>([\s\S]*?)<\/Admonition>/g, admonition);

  const unhandled = markdown
    .replace(/`[^`\n]*`/g, "")
    .match(/<[A-Za-z][^>]*>|\{[A-Z_]+\b[^}]*\}/);
  if (unhandled) {
    throw new Error(
      `llms-full.txt: cannot convert ${unhandled[0]} in ${entry.id}`,
    );
  }

  return markdown
    .replace(/\]\((\/[^)]*)\)/g, (_, path) => `](${absolute(path)})`)
    .replace(/^(#+) /gm, "#$1 ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
