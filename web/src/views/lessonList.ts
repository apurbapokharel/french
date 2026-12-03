import { h } from "../dom";
import { canDoSentence, checkpointByUnit, unitsWithLessons, type Checkpoint, type Unit } from "../content";
import { isCompleted } from "../progress";
import { unreviewedBadge } from "../ui";
import { checkpointSummary } from "./checkpoint";

function checkpointCard(checkpoint: Checkpoint): HTMLElement {
  const summary = checkpointSummary(checkpoint);
  return h(
    "li",
    {},
    h(
      "a",
      { href: `#/checkpoints/${checkpoint.unit}`, class: "lesson-card checkpoint-card" },
      h("span", { class: "lesson-title" }, h("span", { class: "lesson-id" }, "Checkpoint"), checkpoint.title),
      h("span", { class: "can-do" }, `About 10 minutes: review unit ${checkpoint.unit} and try one real-life task.`),
      h(
        "span",
        { class: "badges" },
        summary.done && h("span", { class: "badge done" }, `✓ Done: ${summary.correct}/${summary.total}`),
        unreviewedBadge(checkpoint),
      ),
    ),
  );
}

function outsideLinks(unit: Unit): HTMLElement | null {
  if (unit.outsidePractice.length === 0) return null;
  return h(
    "p",
    { class: "outside-links muted" },
    "Practise outside the site: ",
    ...unit.outsidePractice.flatMap((link, i) => [
      i > 0 ? " · " : "",
      h("a", { href: link.url, target: "_blank", rel: "noopener" }, link.title),
    ]),
  );
}

/**
 * The lesson list, grouped by unit.
 *
 * @returns the page element
 */
export function lessonListView(): HTMLElement {
  return h(
    "div",
    { class: "page" },
    h("h2", {}, "Lessons"),
    h("p", { class: "muted" }, "Milestone M1 (A1). The order is recommended, but every lesson and checkpoint is open."),
    ...unitsWithLessons().map(({ unit, lessons }) =>
      h(
        "section",
        { class: "unit" },
        h("h3", {}, `Unit ${unit.unit}: ${unit.title}`),
        h(
          "ol",
          { class: "lesson-list" },
          ...lessons.map((lesson) =>
            h(
              "li",
              {},
              h(
                "a",
                { href: `#/lessons/${lesson.id}`, class: "lesson-card" },
                h("span", { class: "lesson-title" }, h("span", { class: "lesson-id" }, lesson.id), lesson.title),
                h("span", { class: "can-do" }, canDoSentence(lesson)),
                h(
                  "span",
                  { class: "badges" },
                  isCompleted(lesson.id) && h("span", { class: "badge done" }, "✓ Completed"),
                  unreviewedBadge(lesson),
                ),
              ),
            ),
          ),
          ...[checkpointByUnit(unit.unit)].filter((c) => c !== undefined).map(checkpointCard),
        ),
        outsideLinks(unit),
      ),
    ),
  );
}
