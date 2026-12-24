/**
 * The name of a sweep's cron in the infrastructure, e.g. "expire-holds" becomes "ExpireHolds". Changing how it's derived
 * would replace every deployed sweep.
 */
export function sweepResourceName(name: string): string {
  return name
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");
}
