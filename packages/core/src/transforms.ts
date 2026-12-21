export type Transform<T, Args extends unknown[] = []> = (
  orig: T,
  ...args: Args
) => T;
export type TransformList<T, Args extends unknown[] = []> = Transform<
  T,
  Args
>[];

export function applyTransformList<T, Args extends unknown[] = []>(
  orig: T,
  transforms?: TransformList<T, Args>,
  ...args: Args
): T {
  let current = orig;

  for (const transform of transforms ?? []) {
    current = transform(current, ...args);
  }

  return current;
}

/**
 * Joins what several plugins give into one set of transform lists. Each list runs in the order given: the first
 * plugin's transforms, then the second's, and so on.
 */
export function joinTransforms<
  T extends { [Key in keyof T]?: unknown[] | undefined },
>(all: readonly T[]): T {
  const joined: Record<string, unknown[]> = {};

  for (const lists of all) {
    for (const [key, list] of Object.entries<unknown[] | undefined>(lists)) {
      if (list) joined[key] = [...(joined[key] ?? []), ...list];
    }
  }

  return joined as T;
}
