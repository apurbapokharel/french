import { existsSync, readFileSync, readdirSync } from "node:fs";
import { Ajv } from "ajv";
import addFormats from "ajv-formats";

const contentDir = new URL("../src/content/", import.meta.url);
const readJson = (path: string): unknown => JSON.parse(readFileSync(new URL(path, contentDir), "utf8"));
const jsonFiles = (dir: string): string[] =>
  existsSync(new URL(dir, contentDir))
    ? readdirSync(new URL(dir, contentDir))
        .filter((name) => name.endsWith(".json"))
        .map((name) => `${dir}${name}`)
    : [];

const ajv = new Ajv({ allErrors: true, discriminator: true });
addFormats.default(ajv);
const lessonSchema = readJson("lesson.schema.json") as object;
ajv.addSchema(lessonSchema);
const validateLesson = ajv.getSchema("lesson.schema.json")!;
const validateUnits = ajv.compile(readJson("unit.schema.json") as object);
const validateCheckpoint = ajv.compile(readJson("checkpoint.schema.json") as object);

type Choice = { type: string; options?: string[]; answer?: unknown };
type LessonShape = { id: string; unit: number; order: number; exercises: Choice[]; canDoCheck: Choice[] };
type CheckpointShape = {
  unit: number;
  mixedReview: { lesson: string; exercise: Choice }[];
  checklist: { lesson: string }[];
};

const lessonIds = new Set(jsonFiles("lessons/").map((path) => path.slice("lessons/".length, -".json".length)));

function answerIndexError(exercise: Choice, path: string): string[] {
  return exercise.options && typeof exercise.answer === "number" && exercise.answer >= exercise.options.length
    ? [`${path}/answer: must be an index into options`]
    : [];
}

function lessonErrors(lesson: LessonShape): string[] {
  const errors: string[] = [];
  if (lesson.id !== `${lesson.unit}.${lesson.order}`) errors.push(`/id: must be "${lesson.unit}.${lesson.order}"`);
  for (const field of ["exercises", "canDoCheck"] as const) {
    lesson[field].forEach((exercise, i) => errors.push(...answerIndexError(exercise, `/${field}/${i}`)));
  }
  return errors;
}

function checkpointErrors(checkpoint: CheckpointShape, path: string): string[] {
  const errors: string[] = [];
  if (path !== `checkpoints/${checkpoint.unit}.json`) errors.push(`/unit: must match the file name`);
  const checklistLessons = new Set(checkpoint.checklist.map((item) => item.lesson));
  checkpoint.checklist.forEach((item, i) => {
    if (!item.lesson.startsWith(`${checkpoint.unit}.`)) errors.push(`/checklist/${i}/lesson: must be in unit ${checkpoint.unit}`);
    if (!lessonIds.has(item.lesson)) errors.push(`/checklist/${i}/lesson: no lesson ${item.lesson}`);
  });
  checkpoint.mixedReview.forEach((item, i) => {
    if (!checklistLessons.has(item.lesson)) errors.push(`/mixedReview/${i}/lesson: must be a lesson in the checklist`);
    errors.push(...answerIndexError(item.exercise, `/mixedReview/${i}/exercise`));
  });
  for (const lesson of checklistLessons) {
    if (!checkpoint.mixedReview.some((item) => item.lesson === lesson)) {
      errors.push(`/mixedReview: needs at least one item for lesson ${lesson}`);
    }
  }
  return errors;
}

const targets: [string, typeof validateLesson, (data: unknown, path: string) => string[]][] = [
  ["units.json", validateUnits, () => []],
  ...jsonFiles("lessons/").map((path): [string, typeof validateLesson, (data: unknown) => string[]] => [
    path,
    validateLesson,
    (data) => lessonErrors(data as LessonShape),
  ]),
  ...jsonFiles("checkpoints/").map((path): [string, typeof validateLesson, (data: unknown, path: string) => string[]] => [
    path,
    validateCheckpoint,
    (data, p) => checkpointErrors(data as CheckpointShape, p),
  ]),
];

let failed = false;
for (const [path, validate, crossFieldErrors] of targets) {
  const data = readJson(path);
  const errors = validate(data)
    ? crossFieldErrors(data, path)
    : (validate.errors ?? []).map((error) => `${error.instancePath}: ${error.message}`);
  for (const error of errors) console.error(`${path}${error}`);
  if (errors.length > 0) failed = true;
}
process.exit(failed ? 1 : 0);
