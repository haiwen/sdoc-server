import { applyOperations } from '../../src/modules/sdoc/utils/slate-utils';
import { isOperationListSafe, isOperationPathValid, hasPrototypePollutionKey } from '../../src/modules/sdoc/utils/operation-validation';

const createDocument = () => {
  const elements = [
    {
      id: 'a',
      type: 'paragraph',
      children: [{ id: 'a0', text: 'hello' }],
    },
  ];
  return {
    version: 1,
    elements,
    setLastModifyUser() {},
    setValue(children, version) { this.elements = children; this.version = version; },
  };
};

describe('prototype-pollution guards in operations', () => {
  it('rejects a path containing __proto__', () => {
    expect(isOperationPathValid([0, '__proto__'])).toBe(false);
    expect(isOperationListSafe([{ type: 'set_node', path: [0, '__proto__'], properties: {}, newProperties: {} }])).toBe(false);
  });

  it('rejects a path containing constructor', () => {
    expect(isOperationPathValid([0, 'constructor'])).toBe(false);
  });

  it('rejects non-integer and negative path elements', () => {
    expect(isOperationPathValid([0, -1])).toBe(false);
    expect(isOperationPathValid([0, 1.5])).toBe(false);
    expect(isOperationPathValid([0, '0'])).toBe(false);
    expect(isOperationPathValid([0])).toBe(true);
  });

  it('rejects prototype-related keys recursively', () => {
    // JSON.parse creates own "__proto__" properties, mirroring attacker-supplied data.
    expect(hasPrototypePollutionKey(JSON.parse('{"a": {"__proto__": {}}}'))).toBe(true);
    expect(hasPrototypePollutionKey({ a: { constructor: {} } })).toBe(true);
    expect(hasPrototypePollutionKey({ a: { prototype: {} } })).toBe(true);
    expect(hasPrototypePollutionKey({ a: { text: 'ok' } })).toBe(false);
  });

  it('rejects an invalid destination path', () => {
    expect(isOperationListSafe([{ type: 'move_node', path: [0], newPath: [0, -1] }])).toBe(false);
  });

  it('rejects a batch before applying any operation when a path is invalid', () => {
    const document = createDocument();
    const ok = applyOperations(document, [
      { type: 'insert_text', path: [0, 0], offset: 5, text: ' world' },
      { type: 'remove_node', path: ['invalid'] },
    ], { username: 'editor' });

    expect(ok).toBe(false);
    expect(document.version).toBe(1);
    expect(document.elements[0].children[0].text).toBe('hello');
  });

  it('still applies a legitimate operation', () => {
    const document = createDocument();
    const ok = applyOperations(document, [
      { type: 'insert_text', path: [0, 0], offset: 5, text: ' world' },
    ], { username: 'editor' });

    expect(ok).toBe(true);
    expect(document.elements[0].children[0].text).toBe('hello world');
  });
});
