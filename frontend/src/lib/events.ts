/**
 * The one frontend definition of "started": the start moment itself counts as started.
 * An unreadable start time counts as started, so such an event can never be booked here.
 */
export function hasStarted(startsAt: string, now: Date): boolean {
  const start = Date.parse(startsAt);
  if (Number.isNaN(start)) return true;
  return start <= now.getTime();
}

export function isUpcoming(startsAt: string, now: Date): boolean {
  return !hasStarted(startsAt, now);
}
