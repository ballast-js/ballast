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
