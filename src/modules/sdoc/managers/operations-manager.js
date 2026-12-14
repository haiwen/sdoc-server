import { OPERATIONS_CACHE_LIMIT } from '../constants';
import { listPendingOperationsByDoc, recordOperations, queryOperationCount } from '../dao/operation-log';
import { readSafeOperations } from '../utils/operation-validation';

class OperationsManager {

  constructor() {
    this.instance = null;
    this.operationCountSinceUp = 0;
    this.operationListMap = new Map();
  }

  static getInstance = () => {
    if (!this.instance) {
      this.instance = new OperationsManager();
    }

    return this.instance;
  };

  addOperations = async (docUuid, operations, version, user) => {
    // Save current operations into database
    await recordOperations(docUuid, operations, version, user);
    this.operationCountSinceUp++;

    // Record current operations into memory
    let operationList = this.operationListMap.get(docUuid) || [];
    let item = {operations, version};
    operationList.push(item);
    if (operationList.length >= OPERATIONS_CACHE_LIMIT) {
      operationList = operationList.slice(OPERATIONS_CACHE_LIMIT / 10);
    }
    this.operationListMap.set(docUuid, operationList);
  };

  getLoseOperationList = async (docUuid, version, serverVersion) => {
    let operationList = this.operationListMap.get(docUuid);
    if (!operationList) {
      const records = await listPendingOperationsByDoc(docUuid, version);
      operationList = records.map(record => ({ ...record, version: record.op_id }));
    }

    // Incremental sync requires every version through the snapshot version.
    // A rejected log entry or a cache gap requires a full snapshot.
    const result = [];
    let expectedVersion = version;
    for (const record of operationList) {
      if (record.version <= version || record.version > serverVersion) continue;
      if (record.version !== expectedVersion + 1 || readSafeOperations(record.operations) === null) return null;
      result.push(record);
      expectedVersion = record.version;
    }

    return expectedVersion === serverVersion ? result : null;
  };

  getOperationsSize = (docUuid) => {
    const operationList = this.operationListMap.get(docUuid);
    return operationList.length;
  };

  clearOperations = (docUuid) => {
    this.operationListMap.delete(docUuid);
  };

  getOperationCount = async (interval) => {
    let count = await queryOperationCount(interval);
    return count[0].count;
  };

}

export default OperationsManager;
