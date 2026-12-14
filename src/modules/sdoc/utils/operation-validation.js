const PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const isObject = value => value !== null && typeof value === 'object';

export const isOperationPathValid = (path) => {
  if (!Array.isArray(path)) return false;
  for (let i = 0; i < path.length; i++) {
    if (!Number.isSafeInteger(path[i]) || path[i] < 0) return false;
  }
  return true;
};

// Walk own keys before copying or passing operations to Slate.
export const hasPrototypePollutionKey = (value) => {
  if (!isObject(value)) return false;
  const pending = [value];
  const seen = new WeakSet();
  while (pending.length) {
    const current = pending.pop();
    if (seen.has(current)) continue;
    seen.add(current);

    for (const key of Object.keys(current)) {
      if (PROTOTYPE_KEYS.has(key)) return true;
      if (isObject(current[key])) pending.push(current[key]);
    }
  }
  return false;
};

const isOperationSafe = (op) => {
  if (!isObject(op) || Array.isArray(op) || typeof op.type !== 'string') return false;
  if (op.path !== undefined && !isOperationPathValid(op.path)) return false;
  if (op.newPath !== undefined && !isOperationPathValid(op.newPath)) return false;
  return !hasPrototypePollutionKey(op);
};

export const isOperationListSafe = (operations) => {
  if (!Array.isArray(operations)) return false;
  for (let i = 0; i < operations.length; i++) {
    if (!isOperationSafe(operations[i])) return false;
  }
  return true;
};

export const readSafeOperations = (stored) => {
  let operations = stored;
  if (typeof stored === 'string') {
    try {
      operations = JSON.parse(stored);
    } catch {
      return null;
    }
  }
  return isOperationListSafe(operations) ? operations : null;
};
