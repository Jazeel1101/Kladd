import { makeAppAdapter } from "@kladd/domain";

/**
 * Notion's desktop app. The window title is the open page. The app is always "Notion": on Linux it
 * is known only by its window class (`notion`), and a title of just "Notion" is no page at all.
 */
export const Notion = makeAppAdapter({
  id: "notion",
  bundleIds: ["notion.id", "notion"],
  target: (focus) => {
    const title = focus.title?.trim() ?? "";
    return { app: "Notion", document: title === "" || title === "Notion" ? null : title };
  },
});
