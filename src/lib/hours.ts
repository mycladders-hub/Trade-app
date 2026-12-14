/**
 * Turns a person's taps for one day into worked time per job.
 *
 * clock_on  → starts work on a job
 * switch    → stops the current job, starts another
 * smoko_start / smoko_end → unpaid break inside a shift
 * clock_off → stops work
 *
 * Anything still open at the end of the day is reported as `open` so the
 * office can see a missed clock-off instead of silently counting hours.
 */
export type Tap = {
  type: string;
  at: Date;
  jobId: string | null;
};

export type DaySummary = {
  firstOn: Date | null;
  lastOff: Date | null;
  workedMinutes: number;
  breakMinutes: number;
  byJob: Map<string, number>; // jobId ("" for none) → minutes
  open: boolean; // still clocked on (or never clocked off)
  onSmoko: boolean;
  currentJobId: string | null;
};

export function summariseDay(taps: Tap[], now: Date = new Date()): DaySummary {
  const sorted = [...taps].sort((a, b) => a.at.getTime() - b.at.getTime());
  const byJob = new Map<string, number>();
  let worked = 0;
  let breaks = 0;
  let firstOn: Date | null = null;
  let lastOff: Date | null = null;
  let job: string | null = null;
  let workingSince: Date | null = null;
  let smokoSince: Date | null = null;

  const credit = (until: Date) => {
    if (!workingSince) return;
    const mins = Math.max(0, (until.getTime() - workingSince.getTime()) / 60000);
    worked += mins;
    const key = job ?? "";
    byJob.set(key, (byJob.get(key) ?? 0) + mins);
    workingSince = null;
  };

  for (const t of sorted) {
    switch (t.type) {
      case "clock_on":
        credit(t.at);
        if (!firstOn) firstOn = t.at;
        job = t.jobId;
        workingSince = t.at;
        smokoSince = null;
        break;
      case "switch":
        credit(t.at);
        job = t.jobId;
        if (!smokoSince) workingSince = t.at;
        break;
      case "smoko_start":
        if (workingSince) {
          credit(t.at);
          smokoSince = t.at;
        }
        break;
      case "smoko_end":
        if (smokoSince) {
          breaks += (t.at.getTime() - smokoSince.getTime()) / 60000;
          smokoSince = null;
          workingSince = t.at;
        }
        break;
      case "clock_off":
        if (smokoSince) {
          breaks += (t.at.getTime() - smokoSince.getTime()) / 60000;
          smokoSince = null;
        }
        credit(t.at);
        lastOff = t.at;
        job = null;
        break;
    }
  }

  const open = workingSince !== null || smokoSince !== null;
  const onSmoko = smokoSince !== null;
  // Show running time for an open shift, but it is flagged as open.
  if (workingSince) {
    const since: Date = workingSince;
    const mins = Math.max(0, (now.getTime() - since.getTime()) / 60000);
    worked += mins;
    const key = job ?? "";
    byJob.set(key, (byJob.get(key) ?? 0) + mins);
  }

  return {
    firstOn,
    lastOff,
    workedMinutes: Math.round(worked),
    breakMinutes: Math.round(breaks),
    byJob,
    open,
    onSmoko,
    currentJobId: open ? job : null,
  };
}

/** Status of someone right now, from today's taps. */
export function currentState(taps: Tap[]): "off" | "on" | "smoko" {
  const s = summariseDay(taps);
  if (!s.open) return "off";
  return s.onSmoko ? "smoko" : "on";
}
