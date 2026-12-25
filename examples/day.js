// A made-up day of one project: the rules and nine states. sheets.mjs draws
// it as pictures for the README, day.html plays it.

/** The rules of the example: the same as in the README. */
export const MAPPING = {
  mood: { metric: "quality_index", domain: [40, 90] },
  tiredness: { metric: "open_tasks", domain: [0, 60], curve: "sqrt" },
  anger: { metric: "failed_runs", domain: [0, 20], curve: "log" },
  alarm: { metric: "error_rate", domain: [0, 5] },
  neglect: { metric: "hours_on_shift", domain: [0, 16] },
  hair_messy: { metric: "queue", domain: [0, 200] },
  acne: { metric: "open_bugs", domain: [0, 30] },
  glasses: { metric: "alerts", values: { ok: null, warn: "light", critical: "dark" } },
};

export const UNITS = { error_rate: "%", hours_on_shift: " h" };

// Each state: its time, all metrics, and the ones that make it what it is.
export const DAY = [
  ["9:00 AM", { quality_index: 88, open_tasks: 4, failed_runs: 0, alerts: "ok", open_bugs: 0, queue: 6, hours_on_shift: 0, error_rate: 0.1 }, ["quality_index", "open_tasks", "queue"]],
  ["10:30 AM", { quality_index: 80, open_tasks: 14, failed_runs: 1, alerts: "ok", open_bugs: 2, queue: 80, hours_on_shift: 1.5, error_rate: 0.3 }, ["queue", "open_tasks"]],
  ["12:00 PM", { quality_index: 93, open_tasks: 10, failed_runs: 0, alerts: "ok", open_bugs: 1, queue: 15, hours_on_shift: 3, error_rate: 0.1 }, ["quality_index", "failed_runs"]],
  ["1:30 PM", { quality_index: 62, open_tasks: 18, failed_runs: 9, alerts: "ok", open_bugs: 4, queue: 60, hours_on_shift: 4.5, error_rate: 0.8 }, ["failed_runs", "quality_index"]],
  ["3:00 PM", { quality_index: 45, open_tasks: 24, failed_runs: 12, alerts: "critical", open_bugs: 8, queue: 190, hours_on_shift: 6, error_rate: 4.5 }, ["alerts", "error_rate", "queue"]],
  ["4:30 PM", { quality_index: 64, open_tasks: 28, failed_runs: 3, alerts: "warn", open_bugs: 12, queue: 90, hours_on_shift: 7.5, error_rate: 0.9 }, ["alerts", "error_rate", "open_bugs"]],
  ["6:00 PM", { quality_index: 74, open_tasks: 40, failed_runs: 1, alerts: "ok", open_bugs: 18, queue: 30, hours_on_shift: 9, error_rate: 0.3 }, ["open_tasks", "open_bugs"]],
  ["9:30 PM", { quality_index: 66, open_tasks: 50, failed_runs: 2, alerts: "ok", open_bugs: 20, queue: 25, hours_on_shift: 12.5, error_rate: 0.3 }, ["open_tasks", "hours_on_shift", "quality_index"]],
  ["2:00 AM", { quality_index: 52, open_tasks: 60, failed_runs: 5, alerts: "warn", open_bugs: 24, queue: 150, hours_on_shift: 17, error_rate: 1.6 }, ["hours_on_shift", "open_tasks", "queue", "alerts"]],
];
