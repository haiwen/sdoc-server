import DocumentManager from '../../src/modules/sdoc/managers/document-manager';
import OperationsManager from '../../src/modules/sdoc/managers/operations-manager';
import { listPendingOperationsByDoc, recordOperations } from '../../src/modules/sdoc/dao/operation-log';

jest.mock('../../src/modules/sdoc/dao/operation-log', () => ({
  listPendingOperationsByDoc: jest.fn(),
  recordOperations: jest.fn(),
}));

const docUuid = 'test-document';
const user = { username: 'editor' };
const edit = { type: 'insert_text', path: [0, 0], offset: 5, text: ' world' };
const invalidOperations = [{ type: 'remove_node', path: ['invalid'] }];

const createDocument = () => ({
  docUuid,
  version: 1,
  elements: [{ id: 'paragraph', type: 'paragraph', children: [{ id: 'text', text: 'hello' }] }],
  meta: { need_save: false },
  setLastModifyUser: jest.fn(),
  setValue(elements, version) {
    this.elements = elements;
    this.version = version;
  },
});

const logEntry = (version, operations) => ({
  op_id: version, operations: JSON.stringify(operations), author: user.username,
});

describe('document operation validation at persistence boundaries', () => {
  beforeEach(() => jest.resetAllMocks());

  it('rejects invalid incoming operations before loading or persisting a document', async () => {
    const manager = new DocumentManager();
    manager.getDoc = jest.fn();

    await expect(manager.execOperationsBySocket({
      doc_uuid: docUuid, version: 1, operations: invalidOperations, user,
    })).resolves.toEqual({ success: false, error_type: 'execute_client_operations_error' });
    expect(manager.getDoc).not.toHaveBeenCalled();
    expect(recordOperations).not.toHaveBeenCalled();
  });

  it('continues replay past rejected records and advances the snapshot version', () => {
    const document = createDocument();
    new DocumentManager().applyPendingOperations(document, [
      { op_id: 2, operations: 'invalid JSON', author: user.username },
      logEntry(3, invalidOperations),
      logEntry(4, [edit]),
    ]);

    expect(document.version).toBe(4);
    expect(document.meta.need_save).toBe(true);
    expect(document.elements[0].children[0].text).toBe('hello world');
    expect(document.setLastModifyUser).toHaveBeenCalledTimes(1);
  });

  it('returns no increment across a rejected record but still returns later valid history', async () => {
    listPendingOperationsByDoc.mockImplementation(async (uuid, version) => [
      logEntry(2, invalidOperations), logEntry(3, [edit]),
    ].filter(record => record.op_id > version));
    const manager = new OperationsManager();

    await expect(manager.getLoseOperationList(docUuid, 1, 3)).resolves.toBeNull();
    await expect(manager.getLoseOperationList(docUuid, 2, 3)).resolves.toEqual([
      { ...logEntry(3, [edit]), version: 3 },
    ]);
  });

  it('returns no increment from a cache that starts after a skipped version', async () => {
    const manager = new OperationsManager();
    await manager.addOperations(docUuid, [edit], 3, user);

    await expect(manager.getLoseOperationList(docUuid, 1, 3)).resolves.toBeNull();
    await expect(manager.getLoseOperationList(docUuid, 2, 3)).resolves.toEqual([
      { version: 3, operations: [edit] },
    ]);
  });
});
