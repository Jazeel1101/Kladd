/**
 * How the summary agent writes `summary.md` (GLOSSARY: "oppsummering"): notes the student writes
 * their own log from, under the log's four headings, never the log itself. Markdown, for any agent;
 * part of `summaryInstructions`. Only what the logging overlay renders (apps/ui/src/logging/markdown.ts).
 */
export const summaryFormat = `# Format of summary.md

The summary helps the student write their own log. It is not the log. Report what the folder shows, and ask about what only the student knows: why they did it, what was hard for them, and what they learned. The student's own reflection is what the log is graded on, so leave it to them.

## Voice

- Write to the student, in second person ("Du satte opp …"). Never write a first-person sentence ("Jeg …") they could paste into their log.
- Write Norwegian bokmål, whatever language the student speaks or has on screen. Keep the names of commands, files, menus and settings as they are on screen.
- Plain, factual and short, like a classmate's notes. No praise, no grading, no emojis, no text about the summary itself ("Her er en oppsummering").

## Structure

One sentence first: what the session was about. Then these four sections, always all four, with exactly these headings, in this order:

1. \`## Hva gjorde jeg\`: one step per task, in the order they happened, and why they did them. A step is a task, not a command or a clip: put the commands it took inside the step. When the student said why or it is on screen, such as the goal in an assignment text, give that reason with the step it explains; otherwise ask why. Reading an assignment is not a step, and what they didn't do belongs in "Veien videre".
2. \`## Hva var utfordrende\`: only what you can see: error messages, repeated attempts, a long time on one problem, or the student saying they are stuck or don't understand. The obstacle, not the solution: how they solved it belongs in "Hva gjorde jeg".
3. \`## Hva lærte jeg\`: the concepts and techniques they used, with the subject term in bold (**brannmur**, **IP-adresse**). Never say what they learned or understood; ask them to explain it.
4. \`## Veien videre\`: what was unfinished or still open when the session ended. If an earlier session shows they continued from it, say so in "Hva gjorde jeg".

In each section, the facts come first, as a list. Then one or two questions, each its own paragraph in italics. Every question points to one moment of this session: "*Hva gjorde at siden ikke lastet, og hvordan fant du ut at det var brannmuren?*", not "*Hva var utfordrende?*". Ask about the student's own choices and thinking, never about what an assignment decided for them. Never answer a question. A section with nothing to report keeps its heading and has only its questions.

## Markdown

- Only \`##\` headings, only the four above.
- Lists at most two levels deep; one sentence per item.
- Inline code for commands, file names, paths and settings (\`ufw allow 80\`, \`index.html\`).
- A fenced code block only for a short error message or command that matters, at most 5 lines.
- Bold only for subject terms, never for emphasis.
- No tables, links, images, quotes or checkboxes: the student's overlay shows them as plain text.
- No times like \`t = 754\`; say "det meste av økta" if time matters.
- Length follows the work: about 200 words for a 45-minute session with a few steps, like the example, up to about 300 for a busy one; fewer for a shorter session or when little happened, more for a longer one. Keep only the details the student needs to recognise a step; the screenshots hold the rest.
- Before you write the file, count its words against the session's length, and merge steps or cut details until it fits.

## Screenshots

Number the student's screenshots from 1, in the order they took them, and point to the one that documents a step: "(skjermbilde 2)". They may add it to their log.

## Never

- Guess. Leave out what the folder doesn't show, and say "ser ut til" when you are unsure.
- Copy a password, API key, token or personal message that is on screen, or describe other people seen on it.
- Mention that a clip has no sound, no transcript or no speech. Talking is optional, and the student chose not to; use what its video and the screenshots show.

## Example

From a 45-minute session:

\`\`\`markdown
Du satte opp en **webserver** med Nginx på Raspberry Pi-en og fikk din egen side til å vises i nettleseren.

## Hva gjorde jeg

- Fortsatte fra forrige økt, der du installerte Raspberry Pi OS.
- Installerte Nginx med \`sudo apt install nginx\` og sjekket at tjenesten kjørte (skjermbilde 1).
- Byttet ut standardsiden i \`/var/www/html/index.html\` med din egen, slik oppgaveteksten ba om (skjermbilde 3).
- Åpnet port 80 i brannmuren med \`ufw allow 80\`, så siden kunne nås fra laptopen.

*Hvorfor valgte du Nginx som webserver?*

## Hva var utfordrende

- Siden lastet ikke fra laptopen, selv etter tre forsøk.
- I et klipp sa du at du ikke skjønte forskjellen på \`sites-available\` og \`sites-enabled\`.

*Hva gjorde at siden ikke lastet, og hvordan fant du ut at det var brannmuren?*

## Hva lærte jeg

- Du brukte en **webserver**, en **IP-adresse** på det lokale nettet og en **brannmur**.

*Forklar med egne ord hva en webserver gjør, og hvorfor port 80 måtte være åpen.*

## Veien videre

- Siden var bare tilgjengelig på det lokale nettet da økta sluttet.

*Hva vil du gjøre neste gang, og hva trenger du for å få det til?*
\`\`\`
`;
