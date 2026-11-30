import type { Screenshot } from "@kladd/domain";
import { cn } from "../lib/cn";
import { CopyImage } from "./Captures";
import { parseMarkdown, type Block, type Inline } from "./markdown";

const InlineText = ({ parts }: { readonly parts: ReadonlyArray<Inline> }) =>
  parts.map((part, i) => {
    switch (part.type) {
      case "text":
        return part.text;
      case "code":
        return (
          <code key={i} className="font-mono text-[0.92em] text-foreground">
            {part.text}
          </code>
        );
      case "strong":
        return (
          <strong key={i} className="font-semibold text-foreground">
            <InlineText parts={part.children} />
          </strong>
        );
      case "em":
        return (
          <em key={i}>
            <InlineText parts={part.children} />
          </em>
        );
    }
  });

const plain = (parts: ReadonlyArray<Inline>): string =>
  parts.map((part) => ("children" in part ? plain(part.children) : part.text)).join("");

/** The line without its "(skjermbilde 2)": the screenshot shows beside it instead. */
const withoutPointer = (parts: ReadonlyArray<Inline>): ReadonlyArray<Inline> =>
  parts.map((part) =>
    part.type === "text"
      ? { ...part, text: part.text.replace(/\s*\(skjermbilde \d+\)/gi, "") }
      : part,
  );

/** The screenshot a line points to, as the summary agent numbers them: "(skjermbilde 2)". */
const pointsTo = (parts: ReadonlyArray<Inline>): number | null => {
  const match = /skjermbilde (\d+)/i.exec(plain(parts));
  return match?.[1] === undefined ? null : Number(match[1]);
};

const Blocks = ({
  blocks,
  shots,
}: {
  readonly blocks: ReadonlyArray<Block>;
  readonly shots: ReadonlyArray<Screenshot>;
}) =>
  blocks.map((block, i) => {
    switch (block.type) {
      case "paragraph":
        return (
          <p key={i}>
            <InlineText parts={block.inline} />
          </p>
        );
      case "heading":
        return (
          <h2
            key={i}
            className="pt-1.5 text-[1.07em] leading-[1.3] font-semibold tracking-tight text-foreground first:pt-0"
          >
            <InlineText parts={block.inline} />
          </h2>
        );
      case "code":
        return (
          <pre
            key={i}
            className="shrink-0 overflow-x-auto rounded-lg bg-muted px-3 py-2 font-mono text-[12px] leading-relaxed"
          >
            {block.text}
          </pre>
        );
      case "list": {
        const List = block.ordered ? "ol" : "ul";
        return (
          <List
            key={i}
            className={cn(
              "flex flex-col gap-1 pl-4.5",
              block.ordered ? "list-decimal" : "list-disc",
            )}
          >
            {block.items.map((item, j) => {
              const number = pointsTo(item.inline);
              const shot = number === null ? undefined : shots[number - 1];
              return (
                <li
                  key={j}
                  className={cn(
                    "pl-0.5 marker:text-muted-foreground",
                    shot !== undefined && "relative min-h-10 pe-[68px]",
                  )}
                >
                  <InlineText
                    parts={shot === undefined ? item.inline : withoutPointer(item.inline)}
                  />
                  {shot !== undefined && number !== null && (
                    <CopyImage
                      shot={shot}
                      number={number}
                      className="absolute top-0.5 right-0 w-14"
                    />
                  )}
                  {item.children.length > 0 && (
                    <div className="mt-1 flex flex-col gap-1">
                      <Blocks blocks={item.children} shots={shots} />
                    </div>
                  )}
                </li>
              );
            })}
          </List>
        );
      }
    }
  });

/**
 * The ended session's `summary.md` (GLOSSARY: "oppsummering"), rendered from its Markdown. A line
 * that points to a screenshot shows it beside the line, to copy into the log.
 */
export const Summary = ({
  text,
  shots,
}: {
  readonly text: string;
  readonly shots: ReadonlyArray<Screenshot>;
}) => (
  <div className="flex flex-col gap-2.5 leading-[1.6]">
    <Blocks blocks={parseMarkdown(text)} shots={shots} />
  </div>
);
