import DocumentManager from '../../src/modules/sdoc/managers/document-manager';
import { applyOperations } from '../../src/modules/sdoc/utils/slate-utils';

jest.mock('../../src/modules/sdoc/utils/slate-utils', () => ({
  applyOperations: jest.fn(),
}));

const makeDoc = () => ({
  docUuid: 'aaaa',
  version: 5,
  meta: { need_save: false },
});

const unsafePendingOp = (opId) => ({
  op_id: opId,
  operations: JSON.stringify([{ type: 'set_node', path: [0, '__proto__'] }]),
  author: 'a@a.com',
});

const safePendingOp = (opId) => ({
  op_id: opId,
  operations: JSON.stringify([{ type: 'insert_text', path: [0, 0], offset: 0, text: 'x' }]),
  author: 'a@a.com',
});

describe('applyPendingOperations prototype-safety version handling', () => {
  let manager;

  beforeEach(() => {
    manager = new DocumentManager();
    applyOperations.mockReset();
  });

  it('advances version past an unsafe pending operation without applying it', () => {
    const document = makeDoc();
    manager.applyPendingOperations(document, [unsafePendingOp(6)]);

    expect(document.version).toBe(6);
    expect(document.meta.need_save).toBe(true);
    expect(applyOperations).not.toHaveBeenCalled();
  });

  it('keeps version aligned when an unsafe op is followed by a safe op', () => {
    applyOperations.mockReturnValue(true);
    const document = makeDoc();
    manager.applyPendingOperations(document, [unsafePendingOp(6), safePendingOp(7)]);

    expect(document.version).toBe(7);
    expect(document.meta.need_save).toBe(true);
    expect(applyOperations).toHaveBeenCalledTimes(1);
  });

  it('does not advance version when a safe op fails to apply', () => {
    applyOperations.mockReturnValue(false);
    const document = makeDoc();
    manager.applyPendingOperations(document, [safePendingOp(6)]);

    expect(document.version).toBe(5);
    expect(document.meta.need_save).toBe(false);
    expect(applyOperations).toHaveBeenCalledTimes(1);
  });
});
