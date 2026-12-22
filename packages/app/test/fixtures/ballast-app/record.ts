export function record(dir: string) {
  (globalThis as { lastBuilt?: string }).lastBuilt = dir;
}
