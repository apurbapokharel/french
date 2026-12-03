import { fill, h } from "../dom";
import { reportMistakeUrl, unitByNumber, type Checkpoint, type Unit } from "../content";
import { recordControls, serverNotice, stopRecordingOnLeave } from "../drills";
import { exerciseCard, type ExerciseSlot } from "../exercises";
import {
  checkpointProgress,
  exerciseResult,
  progressSaved,
  resetCheckpoint,
  setTaskSelfCheck,
  type TaskSelfCheck,
} from "../progress";
import { recordingSupported } from "../recorder";
import { frenchItem, unreviewedBadge, voicePanel } from "../ui";

type LineStatus = "pending" | "can" | "practise";

export interface ChecklistLine {
  lesson: string;
  canDo: string;
  correct: number;
  answered: number;
  total: number;
  status: LineStatus;
}

export interface CheckpointSummary {
  lines: ChecklistLine[];
  correct: number;
  answered: number;
  total: number;
  task: TaskSelfCheck | undefined;
  done: boolean;
}

function reviewSlots(checkpoint: Checkpoint): ExerciseSlot[] {
  return checkpoint.mixedReview.map((item, i) => ({
    scope: { checkpoint: checkpoint.unit },
    lessonId: item.lesson,
    key: `mixedReview.${i}`,
    exercise: item.exercise,
  }));
}

/**
 * The learner's checkpoint result so far, from the saved review answers and task self-check.
 *
 * @param checkpoint the checkpoint
 * @returns one line per can-do item with its review score, the totals, the task self-check,
 *   and whether every review item is answered and the task is rated
 */
export function checkpointSummary(checkpoint: Checkpoint): CheckpointSummary {
  const results = reviewSlots(checkpoint).map((slot) => ({ slot, result: exerciseResult(slot.scope, slot.key) }));
  const lines = checkpoint.checklist.map((item): ChecklistLine => {
    const own = results.filter(({ slot }) => slot.lessonId === item.lesson);
    const answered = own.filter(({ result }) => result).length;
    const correct = own.filter(({ result }) => result?.correct).length;
    const status: LineStatus = answered < own.length ? "pending" : correct === own.length ? "can" : "practise";
    return { lesson: item.lesson, canDo: item.canDo, correct, answered, total: own.length, status };
  });
  const task = checkpointProgress(checkpoint.unit)?.task;
  const answered = results.filter(({ result }) => result).length;
  return {
    lines,
    correct: results.filter(({ result }) => result?.correct).length,
    answered,
    total: results.length,
    task,
    done: answered === results.length && task !== undefined,
  };
}

function lineMark(status: LineStatus): HTMLElement {
  const marks: Record<LineStatus, [string, string]> = {
    can: ["✓", "You got every review question for this right"],
    practise: ["↺", "Worth practising again"],
    pending: ["…", "Answer the review questions first"],
  };
  const [mark, title] = marks[status];
  return h("span", { class: `mark ${status}`, title, "aria-label": title }, mark);
}

function resultSection(checkpoint: Checkpoint): { section: HTMLElement; refresh: () => void } {
  const section = h("section", { class: "checkpoint-result" });
  const refresh = () => {
    const summary = checkpointSummary(checkpoint);
    const choose = (value: TaskSelfCheck) => {
      setTaskSelfCheck(checkpoint.unit, value);
      refresh();
    };
    const taskButton = (value: TaskSelfCheck, label: string) =>
      h(
        "button",
        { type: "button", class: summary.task === value ? "primary" : "", "aria-pressed": String(summary.task === value), onclick: () => choose(value) },
        label,
      );
    fill(
      section,
      h("h3", {}, "3. Your result"),
      !progressSaved() &&
        h("p", { class: "notice" }, "This browser is blocking storage, so your result won't be kept after you leave this page."),
      h(
        "ul",
        { class: "checklist" },
        ...summary.lines.map((line) =>
          h(
            "li",
            { class: line.status },
            lineMark(line.status),
            h("span", { class: "can-do-line" }, `I can ${line.canDo}.`),
            h("span", { class: "score" }, line.status === "pending" ? `${line.answered}/${line.total} answered` : `${line.correct}/${line.total}`),
            line.status === "practise" && h("a", { href: `#/lessons/${line.lesson}` }, `Practise lesson ${line.lesson}`),
          ),
        ),
        h(
          "li",
          { class: summary.task === "could" ? "can" : summary.task === "not-yet" ? "practise" : "pending" },
          lineMark(summary.task === "could" ? "can" : summary.task === "not-yet" ? "practise" : "pending"),
          h("span", { class: "can-do-line" }, `I can ${checkpoint.task.canDo}.`),
          h("span", { class: "self-check" }, taskButton("could", "I could do this"), taskButton("not-yet", "Not yet")),
        ),
      ),
      summary.task === "not-yet" &&
        h("p", { class: "muted" }, "That's fine. Go back over the lessons marked ↺, then try the task again. You can take a checkpoint as often as you like."),
      summary.done
        ? h(
            "p",
            { class: "done" },
            `✓ Checkpoint done: ${summary.correct} of ${summary.total} review questions right. Your result is saved. `,
            h("a", { href: "#/progress" }, "See your progress"),
          )
        : h("p", { class: "muted" }, "Your result fills in as you answer the review and rate yourself on the task."),
      h(
        "button",
        {
          type: "button",
          onclick: () => {
            if (!window.confirm("Clear your answers for this checkpoint and start again?")) return;
            resetCheckpoint(checkpoint.unit);
            window.dispatchEvent(new HashChangeEvent("hashchange"));
          },
        },
        "Start again",
      ),
    );
  };
  refresh();
  return { section, refresh };
}

function taskStep(step: Checkpoint["task"]["steps"][number]): HTMLElement {
  const model = h(
    "div",
    { class: "model-answer", hidden: true },
    h("span", { class: "muted" }, "One good answer: "),
    frenchItem(step.model.fr, step.model.uncertain),
    h("span", { class: "en" }, step.model.en),
  );
  const reveal = h(
    "button",
    {
      type: "button",
      "aria-expanded": "false",
      onclick: () => {
        model.hidden = !model.hidden;
        reveal.setAttribute("aria-expanded", String(!model.hidden));
        reveal.textContent = model.hidden ? "Show a model answer" : "Hide the model answer";
      },
    },
    "Show a model answer",
  );
  const english = step.heard && h("p", { class: "en", hidden: true }, step.heard.en);
  const showEnglish =
    english &&
    h(
      "button",
      {
        type: "button",
        class: "reveal",
        onclick: () => {
          english.hidden = !english.hidden;
          showEnglish!.textContent = english.hidden ? "Show English" : "Hide English";
        },
      },
      "Show English",
    );
  const { button, output } = recordControls();
  return h(
    "li",
    { class: "task-step" },
    step.heard &&
      h(
        "div",
        { class: "heard-line" },
        h("span", { class: "speaker" }, step.heard.speaker),
        h("div", { class: "line-body" }, frenchItem(step.heard.fr, step.heard.uncertain), showEnglish, english),
      ),
    h("p", { class: "instruction" }, h("strong", {}, "Your turn: "), step.instruction),
    h("div", { class: "drill-actions" }, recordingSupported && button, reveal),
    model,
    output,
  );
}

function outsidePractice(unit: Unit | undefined): HTMLElement | null {
  if (!unit || unit.outsidePractice.length === 0) return null;
  return h(
    "section",
    { class: "outside-practice" },
    h("h3", {}, "Practise outside the site"),
    h(
      "ul",
      {},
      ...unit.outsidePractice.map((link) => h("li", {}, h("a", { href: link.url, target: "_blank", rel: "noopener" }, link.title))),
    ),
  );
}

/**
 * A unit's checkpoint page: mixed review, a realistic task and the can-do checklist result.
 *
 * @param checkpoint the checkpoint to show
 * @returns the page element
 */
export function checkpointView(checkpoint: Checkpoint): HTMLElement {
  stopRecordingOnLeave();
  const unit = unitByNumber(checkpoint.unit);
  const result = resultSection(checkpoint);
  return h(
    "article",
    { class: "page checkpoint" },
    h("a", { href: "#/lessons", class: "back" }, "← All lessons"),
    h("p", { class: "muted" }, unit ? `Unit ${unit.unit}: ${unit.title} · Checkpoint` : `Unit ${checkpoint.unit} · Checkpoint`),
    h("h2", {}, checkpoint.title, " ", unreviewedBadge(checkpoint)),
    h(
      "p",
      { class: "can-do" },
      `About 10 minutes: a mixed review of unit ${checkpoint.unit}, one real-life task, then your result. It never locks anything: every unit stays open whatever your result.`,
    ),
    checkpoint.review.status === "unreviewed" &&
      h("p", { class: "notice" }, "A fluent French speaker hasn't checked this checkpoint yet, so it may contain mistakes."),
    voicePanel(),
    h(
      "section",
      {},
      h("h3", {}, "1. Mixed review"),
      h("p", { class: "muted" }, "Questions from across the unit. Each answer is checked straight away."),
      h("ol", { class: "exercises" }, ...reviewSlots(checkpoint).map((slot) => exerciseCard(slot, undefined, result.refresh))),
    ),
    h(
      "section",
      { class: "task" },
      h("h3", {}, `2. Your task: ${checkpoint.title}`),
      h("p", {}, checkpoint.task.setting),
      recordingSupported && serverNotice(),
      h("ol", { class: "task-steps" }, ...checkpoint.task.steps.map(taskStep)),
    ),
    result.section,
    outsidePractice(unit),
    h(
      "footer",
      { class: "lesson-footer" },
      h("a", { href: reportMistakeUrl(checkpoint), target: "_blank", rel: "noopener" }, "Report a mistake in this checkpoint"),
    ),
  );
}
