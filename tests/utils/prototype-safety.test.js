import {
  isValidPath,
  hasPrototypePollutionKeys,
  validateOperationsForPrototypeSafety,
} from '../../src/modules/sdoc/utils/prototype-safety';
import { applyOperations } from '../../src/modules/sdoc/utils/slate-utils';
import Document from '../../src/modules/sdoc/models/document';

describe('prototype pollution operation validation', () => {
  it('accepts arrays of non-negative integers as paths', () => {
    expect(isValidPath([0])).toBe(true);
    expect(isValidPath([0, 1, 2])).toBe(true);
    expect(isValidPath([])).toBe(true);
  });

  it('rejects non-integer, negative, or non-array paths', () => {
    expect(isValidPath(['__proto__'])).toBe(false);
    expect(isValidPath([0, '__proto__'])).toBe(false);
    expect(isValidPath([0, 'constructor'])).toBe(false);
    expect(isValidPath([0, 'prototype'])).toBe(false);
    expect(isValidPath([0, 1.5])).toBe(false);
    expect(isValidPath([-1])).toBe(false);
    expect(isValidPath('0')).toBe(false);
    expect(isValidPath(null)).toBe(false);
    expect(isValidPath(undefined)).toBe(false);
  });

  it('detects prototype-related keys recursively', () => {
    expect(hasPrototypePollutionKeys(JSON.parse('{"newProperties":{"__proto__":{}}}'))).toBe(true);
    expect(hasPrototypePollutionKeys(JSON.parse('{"node":{"__proto__":{}}}'))).toBe(true);
    expect(hasPrototypePollutionKeys({ properties: { constructor: {} } })).toBe(true);
    expect(hasPrototypePollutionKeys({ properties: { prototype: {} } })).toBe(true);
    expect(hasPrototypePollutionKeys([JSON.parse('{"__proto__":{}}')])).toBe(true);
    expect(hasPrototypePollutionKeys({ type: 'insert_text', path: [0, 0], text: 'x' })).toBe(false);
    expect(hasPrototypePollutionKeys('text')).toBe(false);
    expect(hasPrototypePollutionKeys(null)).toBe(false);
  });

  it('accepts safe operations and rejects unsafe ones', () => {
    const safe = [
      { type: 'insert_text', path: [0, 0], offset: 0, text: 'x' },
      { type: 'move_node', path: [0, 1], newPath: [0, 2] },
    ];
    expect(validateOperationsForPrototypeSafety(safe)).toBe(true);

    expect(validateOperationsForPrototypeSafety(null)).toBe(false);
    expect(validateOperationsForPrototypeSafety('x')).toBe(false);
    expect(validateOperationsForPrototypeSafety([{ type: 'set_node', path: [0, '__proto__'] }])).toBe(false);
    expect(validateOperationsForPrototypeSafety([JSON.parse('{"type":"set_node","path":[0],"newProperties":{"__proto__":{}}}')])).toBe(false);
    expect(validateOperationsForPrototypeSafety([null])).toBe(false);
    expect(validateOperationsForPrototypeSafety([{ type: 'move_node', path: [0], newPath: ['__proto__'] }])).toBe(false);
  });

  it('applyOperations rejects unsafe operations without polluting Object.prototype', () => {
    const content = {
      children: [
        { type: 'paragraph', children: [{ text: 'hello' }] },
      ],
    };
    const document = new Document('aaaa', 'aa.sdoc', content);
    const user = { username: 'aa@aa.com' };
    const operations = [
      {
        type: 'set_node',
        path: [0, 0, '__proto__'],
        properties: {},
        newProperties: { polluted: 'yes', admin: true, file_uuid: 'attacker-uuid' },
      },
    ];

    const result = applyOperations(document, operations, user);

    expect(result).toBe(false);
    expect(({}).polluted).toBeUndefined();
    expect(({}).admin).toBeUndefined();
    expect(({}).file_uuid).toBeUndefined();
  });
});
