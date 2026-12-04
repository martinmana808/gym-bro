"use client";

import { useState, useTransition } from "react";
import { importWeeksProgram, type ImportWeeksDay } from "@/app/actions";
import { parseWeeksCsv, type WeeksParseResult, type WeekTarget } from "@/lib/import";

function targetLabel(t: WeekTarget): string {
  const w =
    t.targetWeight == null
      ? "body"
      : `${t.targetWeight}${t.weightUnit === "bricks" ? "br" : "kg"}`;
  const reps =
    t.repScheme === "failure"
      ? "F"
      : t.repScheme === "range"
        ? `${t.repsMin}-${t.repsMax}`
        : `${t.repsMin}`;
  return `${w}×${reps}`;
}

export function ImportWizard() {
  const [programName, setProgramName] = useState("");
  const [text, setText] = useState("");
  const [result, setResult] = useState<WeeksParseResult | null>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const buildDays = (): ImportWeeksDay[] =>
    result!.days.map((day) => ({
      name: day.name,
      exercises: day.exercises.map((e) => ({
        name: e.name,
        sets: e.sets,
        sectionName: e.sectionName,
        perWeek: e.perWeek,
      })),
    }));

  if (!result) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-ink/60">
          Paste your workout below (or upload a CSV) — days down the page, weeks across as columns.
          Nothing is imported until you confirm the preview.
        </p>
        <label className="flex flex-col gap-1.5 text-sm text-ink/60">
          Workout name (optional — taken from a “Program,” line otherwise)
          <input
            type="text"
            value={programName}
            onChange={(e) => setProgramName(e.target.value)}
            className="field p-3.5 text-sm"
            placeholder="My Split"
          />
        </label>
        <textarea
          className="field h-56 w-full p-3.5 font-mono text-xs"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            "Program,My Split\nDay 1,Sets,Week 1,Week 2,Week 3\n# Chest\nBench press,4,40kg x 8,42.5kg x 8,45kg x 6"
          }
        />
        <input
          type="file"
          accept=".csv,.txt"
          className="text-sm text-ink/60 file:mr-3 file:rounded-full file:border file:border-ink/25 file:bg-transparent file:px-4 file:py-1.5 file:text-ink"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) file.text().then(setText);
          }}
        />
        <a
          href="/workout-example.csv"
          download
          className="text-center text-sm text-ink/60 underline underline-offset-4 transition hover:text-ink"
        >
          Download workout-example.csv
        </a>
        <button
          disabled={!text.trim()}
          onClick={() => setResult(parseWeeksCsv(text))}
          className="btn btn-primary py-3.5"
        >
          Preview import
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {result.warnings.map((w) => (
        <p key={w} className="text-sm text-ink">
          ⚠ {w}
        </p>
      ))}
      <p className="text-xs text-ink/60">
        {result.days.length} day{result.days.length === 1 ? "" : "s"} · {result.weekNames.length} week
        {result.weekNames.length === 1 ? "" : "s"} ({result.weekNames.join(", ")})
      </p>
      {result.days.map((day, di) => (
        <section key={di} className="card p-4">
          <h2 className="font-semibold tracking-tight">{day.name}</h2>
          <div className="mt-3 flex flex-col gap-3">
            {day.exercises.map((e, ei) => (
              <div key={ei} className="well p-3.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-medium">{e.name}</span>
                  <span className="text-xs text-ink/60">{e.sets} sets</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {e.sectionName && (
                    <span className="rounded-full bg-ink/6 px-2.5 py-1 text-xs text-ink">
                      {e.sectionName}
                    </span>
                  )}
                  {e.perWeek.map((t, wi) => (
                    <span
                      key={wi}
                      className="rounded-full bg-ink/12 px-2.5 py-1 text-xs metric text-ink"
                      title={result.weekNames[wi]}
                    >
                      W{wi + 1}: {targetLabel(t)}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}

      {error && <p className="text-sm text-alert">{error}</p>}
      <div className="flex gap-3">
        <button
          onClick={() => setResult(null)}
          className="btn btn-ghost flex-1 py-3.5"
        >
          Back
        </button>
        <button
          disabled={pending || result.days.length === 0}
          onClick={() =>
            startTransition(async () => {
              try {
                await importWeeksProgram(
                  programName.trim() || result.programName || "Imported program",
                  result.weekNames,
                  buildDays(),
                );
              } catch (e) {
                if (e && typeof e === "object" && "digest" in e) throw e;
                setError("Import failed — nothing may have been saved. Try again.");
              }
            })
          }
          className="btn btn-primary flex-1 py-3.5"
        >
          {pending ? "Importing…" : "Import"}
        </button>
      </div>
    </div>
  );
}
