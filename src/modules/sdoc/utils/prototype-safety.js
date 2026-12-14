/**
 * Prototype-pollution defenses for document operations.
 *
 * A crafted document operation can carry a non-integer path element such as
 * "__proto__" or a dangerous own key inside `node` / `properties` /
 * `newProperties`. When Slate traverses or writes nodes with those values, it
 * can read from or write to the object prototype chain and pollute
 * Object.prototype. These helpers reject such operations before they are
 * copied or applied, including operations replayed from `sdoc_operation_log`.
 */

const PROTOTYPE_POLLUTION_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const isObjectLike = (value) => value !== null && typeof value === 'object';

export const isPrototypePollutionKey = (key) => PROTOTYPE_POLLUTION_KEYS.has(key);

/**
 * Recursively inspect own enumerable keys and report any prototype-related key.
 * Uses Object.keys (own enumerable keys only) and rejects before recursing so
 * the prototype chain itself is never dereferenced.
 */
export const hasPrototypePollutionKeys = (value) => {
  if (!isObjectLike(value)) return false;

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (hasPrototypePollutionKeys(value[i])) return true;
    }
    return false;
  }

  const keys = Object.keys(value);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (isPrototypePollutionKey(key)) return true;
    if (hasPrototypePollutionKeys(value[key])) return true;
  }
  return false;
};

/**
 * Slate paths must be arrays of non-negative integers. Anything else (for
 * example a "__proto__" string) is rejected before Slate can traverse it.
 */
export const isValidPath = (path) => {
  if (!Array.isArray(path)) return false;
  for (let i = 0; i < path.length; i++) {
    if (!Number.isInteger(path[i]) || path[i] < 0) return false;
  }
  return true;
};

export const isValidOperationForPrototypeSafety = (op) => {
  if (!isObjectLike(op) || Array.isArray(op)) return false;
  if (hasPrototypePollutionKeys(op)) return false;
  if (op.path !== undefined && !isValidPath(op.path)) return false;
  if (op.newPath !== undefined && !isValidPath(op.newPath)) return false;
  return true;
};

export const validateOperationsForPrototypeSafety = (operations) => {
  if (!Array.isArray(operations)) return false;
  for (let i = 0; i < operations.length; i++) {
    if (!isValidOperationForPrototypeSafety(operations[i])) return false;
  }
  return true;
};
