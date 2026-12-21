export type Transform<T> = (orig: T) => T;
export type TransformList<T> = Transform<T>[];

export function applyTransformList<T>(
  orig: T,
  transforms?: TransformList<T>,
): T {
  let current = orig;

  for (const transform of transforms ?? []) {
    current = transform(current);
  }

  return current;
}
