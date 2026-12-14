import OperationsManager from '../../src/modules/sdoc/managers/operations-manager';
import { listPendingOperationsByDoc } from '../../src/modules/sdoc/dao/operation-log';

jest.mock('../../src/modules/sdoc/dao/operation-log', () => ({
  listPendingOperationsByDoc: jest.fn(),
  recordOperations: jest.fn(),
  queryOperationCount: jest.fn(),
}));

const unsafeOps = JSON.stringify([{ type: 'set_node', path: [0, '__proto__'] }]);
const safeOps = JSON.stringify([{ type: 'insert_text', path: [0, 0], offset: 0, text: 'x' }]);

describe('getLoseOperationList operation validation', () => {
  let manager;

  beforeEach(() => {
    manager = new OperationsManager();
    listPendingOperationsByDoc.mockReset();
  });

  it('returns null when the in-memory list contains an unsafe operation', async () => {
    manager.operationListMap.set('doc1', [
      { operations: JSON.parse(unsafeOps), version: 6 },
      { operations: JSON.parse(safeOps), version: 7 },
    ]);

    const result = await manager.getLoseOperationList('doc1', 5);

    expect(result).toBeNull();
  });

  it('returns the filtered in-memory operations when all are safe', async () => {
    const items = [
      { operations: JSON.parse(safeOps), version: 6 },
      { operations: JSON.parse(safeOps), version: 7 },
    ];
    manager.operationListMap.set('doc1', items);

    const result = await manager.getLoseOperationList('doc1', 5);

    expect(result).toEqual([items[0], items[1]]);
  });

  it('returns null when the database list contains an unsafe operation', async () => {
    listPendingOperationsByDoc.mockResolvedValue([
      { operations: unsafeOps, op_id: 6, author: 'a@a.com' },
      { operations: safeOps, op_id: 7, author: 'a@a.com' },
    ]);

    const result = await manager.getLoseOperationList('doc1', 5);

    expect(result).toBeNull();
  });

  it('returns the database operations with version when all are safe', async () => {
    listPendingOperationsByDoc.mockResolvedValue([
      { operations: safeOps, op_id: 6, author: 'a@a.com' },
    ]);

    const result = await manager.getLoseOperationList('doc1', 5);

    expect(result).toEqual([
      { operations: safeOps, op_id: 6, author: 'a@a.com', version: 6 },
    ]);
  });

  it('treats malformed JSON operations as unsafe and returns null', async () => {
    listPendingOperationsByDoc.mockResolvedValue([
      { operations: '{not valid json', op_id: 6, author: 'a@a.com' },
    ]);

    const result = await manager.getLoseOperationList('doc1', 5);

    expect(result).toBeNull();
  });
});
