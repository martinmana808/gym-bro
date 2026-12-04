import { Fragment } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUserId } from "@/auth";
import { getProgramSheet } from "@/db/queries";
import { BackLink } from "@/components/BackLink";

export const dynamic = "force-dynamic";

export default async function SheetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await requireUserId();
  const sheet = await getProgramSheet(id, userId);
  if (!sheet) notFound();

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-6 pb-12 pt-6">
      <BackLink href={`/workouts/${id}`} />
      <header className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="page-title truncate">{sheet.program.name}</h1>
          <p className="text-sm text-ink/60">Spreadsheet view · all weeks &amp; sessions</p>
        </div>
        <a
          href={`/workouts/${id}/sheet/export`}
          className="btn btn-ghost shrink-0 px-5 py-2 text-sm"
        >
          ⬇ Export CSV
        </a>
      </header>

      {sheet.days.map((day) => (
        <section key={day.id} className="flex flex-col gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-[0.15em] text-ink/60">
            {day.name}
          </h2>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-max border-collapse text-sm">
              <thead>
                <tr className="bg-ink/6">
                  <th
                    rowSpan={2}
                    className="sticky left-0 z-10 bg-ink/6 px-3 py-2 text-left font-medium text-ink"
                  >
                    Exercise
                  </th>
                  {day.weeks.map((w) => (
                    <th
                      key={w.position}
                      colSpan={1 + w.sessions.length}
                      className="border-l border-ink/12 px-3 py-1.5 text-center section-label"
                    >
                      {w.name}
                    </th>
                  ))}
                </tr>
                <tr className="bg-ink/6 text-ink/60">
                  {day.weeks.map((w) => (
                    <Fragment key={w.position}>
                      <th className="border-l border-ink/12 px-3 py-1.5 text-left font-medium">
                        Target
                      </th>
                      {w.sessions.map((s) => (
                        <th key={s.id} className="px-3 py-1.5 text-left font-normal">
                          <Link href={`/sessions/${s.id}`} className="hover:text-ink">
                            {s.label}
                          </Link>
                        </th>
                      ))}
                    </Fragment>
                  ))}
                </tr>
              </thead>
              <tbody>
                {day.rows.map((row, ri) => {
                  const prevSection = ri > 0 ? day.rows[ri - 1].sectionName : null;
                  const showSection = row.sectionName && row.sectionName !== prevSection;
                  const totalCols = 1 + day.weeks.reduce((n, w) => n + 1 + w.sessions.length, 0);
                  return (
                    <Fragment key={row.key + ri}>
                      {showSection && (
                        <tr>
                          <td
                            colSpan={totalCols}
                            className="border-l-2 border-ink bg-canvas px-3 py-1 section-label"
                          >
                            {row.sectionName}
                          </td>
                        </tr>
                      )}
                      {/* Supersets get a bracket down the exercise column —
                          a rule, not another label, so the grid stays readable. */}
                      <tr className={row.groupSize > 1 ? "" : "border-t border-ink/12"}>
                        <td className="sticky left-0 z-10 bg-canvas/95 px-3 font-medium">
                          {/* The rule is absolute so it fills the row edge to
                              edge — adjacent rows then join into one bracket. */}
                          <span className="relative block py-2 pl-3">
                            {row.groupSize > 1 && (
                              <span
                                aria-hidden
                                className={`absolute inset-y-0 left-0 w-0.5 bg-ink/35 ${
                                  row.groupPos === 1 ? "rounded-t-full" : ""
                                } ${row.groupPos === row.groupSize ? "rounded-b-full" : ""}`}
                              />
                            )}
                            {row.name}
                          </span>
                        </td>
                        {row.byWeek.map((c, wi) => (
                          <Fragment key={wi}>
                            <td className="border-l border-ink/12 px-3 py-2 metric text-ink/60">
                              {c?.target ?? ""}
                            </td>
                            {day.weeks[wi].sessions.map((s, si) => (
                              <td key={s.id} className="px-3 py-2 metric text-ink">
                                {c?.sessions[si] ?? ""}
                              </td>
                            ))}
                          </Fragment>
                        ))}
                      </tr>
                    </Fragment>
                  );
                })}
                {day.rows.length === 0 && (
                  <tr>
                    <td className="px-3 py-3 text-ink/60">No exercises yet.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </main>
  );
}
