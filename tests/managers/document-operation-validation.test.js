import DBHelper from '../../src/db-helper';
import DocumentManager from '../../src/modules/sdoc/managers/document-manager';
import Document from '../../src/modules/sdoc/models/document';

jest.mock('../../src/db-helper', () => jest.fn());

const docUuid = 'test-document';
const user = { username: 'editor' };

const createDocument = () => new Document(docUuid, 'test.sdoc', {
  format_version: 4,
  version: 1,
  elements: [{ id: 'paragraph', type: 'paragraph', children: [{ id: 'text', text: 'hello' }] }],
});

describe('document operation log format', () => {
  beforeEach(() => DBHelper.mockReset().mockResolvedValue({ affectedRows: 1 }));

  it('records successful operations as a JSON array without changing their format', async () => {
    const manager = new DocumentManager();
    manager.documents.set(docUuid, createDocument());
    const operations = [
      { type: 'insert_text', path: [0, 0], offset: 5, text: ' world' },
      { type: 'move_node', path: [0], newPath: [1] },
    ];

    await expect(manager.execOperationsBySocket({
      doc_uuid: docUuid, version: 1, operations, user,
    })).resolves.toEqual({ success: true, version: 2 });

    expect(DBHelper).toHaveBeenCalledTimes(1);
    const [sql, [storedUuid, storedVersion, , storedOperations, storedAuthor]] = DBHelper.mock.calls[0];
    expect(sql).toContain('INSERT INTO `sdoc_operation_log`');
    expect([storedUuid, storedVersion, storedAuthor]).toEqual([docUuid, 2, user.username]);
    expect(typeof storedOperations).toBe('string');
    expect(JSON.parse(storedOperations)).toEqual([
      { type: 'insert_text', path: [0, 0], offset: 5, text: ' world' },
      { type: 'move_node', path: [0], newPath: [1] },
    ]);
  });

  it.each([
    { type: 'remove_node', path: ['invalid'] },
    { type: 'move_node', path: [0], newPath: [-1] },
    { type: 'remove_node', path: [0], node: { metadata: { prototype: {} } } },
  ])('does not record operations with an invalid format: %p', async operation => {
    const manager = new DocumentManager();
    manager.getDoc = jest.fn();

    await expect(manager.execOperationsBySocket({
      doc_uuid: docUuid, version: 1, operations: [operation], user,
    })).resolves.toEqual({ success: false, error_type: 'execute_client_operations_error' });
    expect(manager.getDoc).not.toHaveBeenCalled();
    expect(DBHelper).not.toHaveBeenCalled();
  });
});
