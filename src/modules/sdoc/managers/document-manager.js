import fs from 'fs';
import { v4 } from "uuid";
import deepCopy from 'deep-copy';
import { SAVE_INTERVAL, SEAHUB_SERVER } from "../../../config/config";
import logger from "../../../loggers";
import { deleteDir, getErrorMessage, errorHandle } from "../../../utils";
import seaServerAPI from "../api/sea-server-api";
import { DOC_CACHE_TIME } from '../constants';
import Document from '../models/document';
import { generateDefaultDocContent, isSdocContentValid, normalizeChildren } from '../models/document-utils';
import { applyOperations } from '../utils/slate-utils';
import { isOperationListSafe, readSafeOperations } from '../utils/operation-validation';
import { listPendingOperationsByDoc } from '../dao/operation-log';
import OperationsManager from './operations-manager';
import UsersManager from './users-manager';
import ElementCommandManager from './element-command-manager';

class DocumentManager {

  constructor() {
    this.instance = null;
    this.users = [];
    this.documents = new Map();
    this.documentLoadPromises = new Map();

    // save infos
    this.isSaving = false;
    this.lastSavingInfo = {};
  }

  static getInstance = () => {
    if (this.instance) {
      return this.instance;
    }
    this.instance = new DocumentManager();
    return this.instance;
  };

  startSaveTimer = () => {
    this.saveTimer = setInterval(() => {
      this.saveAllDocs();
    }, SAVE_INTERVAL);

    process.on('SIGTERM', () => {
      logger.info('Exiting server process:', process.pid);
      this.saveAllDocs();
      setInterval(() => {
        clearInterval(this.saveTimer);
        process.kill(process.pid, 'SIGKILL');
      }, SAVE_INTERVAL);
    });
  };

  saveAllDocs = async () => {
    if (this.isSaving) {
      logger.info('Last save task not completed.');
      return;
    }

    this.isSaving = true;

    let savedDocs = [];
    let unsavedDocs = [];
    const startTime = Date.now();
    const docUuids = this.documents.keys();
    for (let docUuid of docUuids) {
      // Save document
      const saveFlag = await this.saveDoc(docUuid);
      if (saveFlag) {
        savedDocs.push(docUuid);
      } else {
        unsavedDocs.push(docUuid);
      }
    }
    // record saving message
    const count = savedDocs.length;
    logger.info(`${count} docs saved.`);

    this.isSaving = false;
    this.lastSavingInfo.count = count;
    this.lastSavingInfo.startTime = startTime;
    this.lastSavingInfo.endTime = Date.now();

    this.removeDocsWithNoAccess(unsavedDocs);
  };

  reloadDoc = async (docUuid, docName) => {
    this.removeDocFromMemory(docUuid);

    let result = null;
    try {
      result = await seaServerAPI.getDocContent(docUuid);
    } catch (err) {
      errorHandle(err);
      const error = new Error('The content of the document loaded error');
      error.error_type = 'content_load_invalid';
      error.from_url = `${SEAHUB_SERVER}/api/v2.1/seadoc/content/${docUuid}/`;
      throw error;
    }

    const docContent = result.data ? result.data : generateDefaultDocContent(docName);
    if (!isSdocContentValid(docContent)) {
      const error = new Error('The content of the document does not conform to the sdoc specification');
      error.error_type = 'content_invalid';
      throw error;
    }
    const doc = new Document(docUuid, docName, docContent);

    this.documents.set(docUuid, doc);
    return doc.toJson();
  };

  getDoc = async (docUuid, docName, docTitle, username) => {
    const document = this.documents.get(docUuid);
    if (document) {
      return document.toJson();
    }

    let loadPromise = this.documentLoadPromises.get(docUuid);
    if (!loadPromise) {
      loadPromise = this.loadDocFromServer(docUuid, docName, docTitle, username);
      this.documentLoadPromises.set(docUuid, loadPromise);
    }

    try {
      return await loadPromise;
    } finally {
      if (this.documentLoadPromises.get(docUuid) === loadPromise) {
        this.documentLoadPromises.delete(docUuid);
      }
    }
  };

  loadDocFromServer = async (docUuid, docName, docTitle, username) => {
    let result = null;
    try {
      result = await seaServerAPI.getDocContent(docUuid);
    } catch (err) {
      errorHandle(err);
      const error = new Error('The content of the document loaded error');
      error.error_type = 'content_load_invalid';
      if (err.response && err.response.status === 404) {
        error.error_code = 'document_not_found';
      }
      error.from_url = `${SEAHUB_SERVER}/api/v2.1/seadoc/content/${docUuid}/`;
      throw error;
    }

    const docContent = result.data ? result.data : generateDefaultDocContent(docTitle, username);
    if (!isSdocContentValid(docContent)) {
      const error = new Error('The content of the document does not conform to the sdoc specification');
      error.error_type = 'content_invalid';
      throw error;

    }
    const doc = new Document(docUuid, docName, docContent);

    // apply pending operations
    const results = await listPendingOperationsByDoc(docUuid, doc.version);
    if (results.length) {
      logger.info(`doc ${docName}(${docUuid}) re-execute ${results.length} pending operations`);
      this.applyPendingOperations(doc, results);
    }

    this.documents.set(docUuid, doc);
    // save doc when content is empty
    if (!result.data) {
      doc.setMeta({need_save: true});
      await this.saveDoc(docUuid);
    }
    return doc.toJson();
  };

  saveDoc = async (docUuid) => {
    const document = this.documents.get(docUuid);
    // The save function is an asynchronous function, which does not affect the normal execution of other programs,
    // and there is a possibility that the file has been deleted when the next file is saved
    if (!document) {
      logger.info(`SDoc ${docUuid} has been removed from memory`);
      return Promise.resolve(false);
    }
    const meta = document.getMeta();
    if (meta.is_saving || !meta.need_save) { // is saving
      return Promise.resolve(false);
    }

    document.setMeta({is_saving: true});

    // Get save info
    const { version, format_version, elements, docName, last_modify_user = '' } = document;
    const docContent = { version, format_version, elements, last_modify_user };

    let saveFlag = false;
    const tempPath = `/tmp/` + v4();
    fs.writeFileSync(tempPath, JSON.stringify(docContent), { flag: 'w+' });
    try {
      await seaServerAPI.saveDocContent(docUuid, {path: tempPath}, docContent.last_modify_user);
      saveFlag = true;
      logger.info(`${docName}(${docUuid}) saved`);
    } catch(err) {
      saveFlag = false;
      const message = getErrorMessage(err);
      if (message.status && message.status === 404) {
        logger.info(`${docName}(${docUuid}) save failed`);
        logger.info(JSON.stringify(message));
        await this.removeDoc(docUuid);
      } else {
        logger.error(`${docName}(${docUuid}) save failed`);
        logger.error(JSON.stringify(message));
      }
    } finally {
      deleteDir(tempPath);
    }

    document.setMeta({is_saving: false, need_save: false});
    return Promise.resolve(saveFlag);
  };

  removeDoc = async (docUuid) => {
    const removeFlag = await this.removeDocFromMemory(docUuid);
    return Promise.resolve(removeFlag);
  };

  removeDocFromMemory = async (docUuid) => {
    if (this.documents.has(docUuid)) {
      logger.info('Removed doc ', docUuid, ' from memory');
      const operationsManager = OperationsManager.getInstance();
      operationsManager.clearOperations(docUuid);
      this.documents.delete(docUuid);
    }
    return Promise.resolve(true);
  };

  isDocInMemory = (docUuid) => {
    return this.documents.has(docUuid);
  };

  applyElementCommands = async (docUuid, docName, docTitle, username, request) => {
    if (!this.documents.get(docUuid)) {
      await this.getDoc(docUuid, docName, docTitle, username);
    }

    const document = this.documents.get(docUuid);
    if (!document) {
      const error = new Error('Document is not available for element command execution');
      error.error_code = 'document_not_found';
      throw error;
    }

    const elementCommandManager = new ElementCommandManager();
    const plan = elementCommandManager.prepare(document, request);
    const version = document.version + 1;

    document.setLastModifyUser({ username });
    document.setValue(plan.elements, version);

    const operationsManager = OperationsManager.getInstance();
    operationsManager.addOperationsInBackground(docUuid, plan.operations, version, { username }).catch(err => {
      logger.error('Save element command operations to database error:', document.docUuid, plan.operations, err);
    });

    return { version, plan };
  };

  removeDocs(docUuids) {
    for (let docUuid of docUuids) {
      if (this.documents.has(docUuid)) {
        logger.info('Removed doc ', docUuid, ' from memory');
        this.documents.delete(docUuid);
      }
    }
  }

  removeDocsWithNoAccess(docUuids) {
    const usersManager = UsersManager.getInstance();
    for (let i = 0; i < docUuids.length; i++) {
      const docUuid = docUuids[i];
      const users = usersManager.getDocUsers(docUuid);
      if (users.length > 0) {
        continue;
      }
      const document = this.documents.get(docUuid);
      if (!document) {
        continue;
      }
      const meta = document.getMeta();
      const currentTime = new Date().getTime();
      if (currentTime - meta.last_access > DOC_CACHE_TIME) {
        this.removeDoc(docUuid);
        logger.info(`Regularly clear files that no one has accessed: ${docUuid}`);
      }
    }
  }

  normalizeSdoc = (docUuid) => {
    const document = this.documents.get(docUuid);
    document.elements = normalizeChildren(document.elements);
  };

  execOperationsBySocket = async (params, docName) => {
    const { doc_uuid, version: clientVersion, operations, user } = params;
    if (!isOperationListSafe(operations)) {
      logger.warn('Rejected unsafe document operations.', doc_uuid);
      return { success: false, error_type: 'execute_client_operations_error' };
    }

    let document = this.documents.get(doc_uuid);
    if (!document) {
      try {
        // Load the document before executing op to avoid the document not being loaded into the memory after disconnection and reconnection
        await this.getDoc(doc_uuid, docName);
        document = this.documents.get(doc_uuid);
      } catch(e) {
        logger.error(`SOCKET_MESSAGE: Load ${docName}(${doc_uuid}) doc content error`);
        const result = {
          success: false,
          error_type: 'load_document_content_error',
        };
        return Promise.resolve(result);
      }
    }

    if (!document) {
      return Promise.resolve({
        success: false,
        error_type: 'load_document_content_error',
      });
    }

    const { version: serverVersion } = document;
    if (serverVersion !== clientVersion) {
      const operationsManager = OperationsManager.getInstance();
      const loseOperations = await operationsManager.getLoseOperationList(doc_uuid, clientVersion, serverVersion);
      if (loseOperations === null) {
        return { success: false, error_type: 'execute_client_operations_error' };
      }
      const result = {
        success: false,
        error_type: 'version_behind_server',
        lose_operations: loseOperations,
      };
      logger.warn('Versions do not match: clientVersion: %s, serverVersion: %s', clientVersion, serverVersion);
      logger.warn('apply operations failed: sdoc uuid is %s, modified user is %s, execute operations %o', document.docUuid, user.username, operations);
      return Promise.resolve(result);
    }

    // execute operations success
    let isExecuteSuccess = false;
    try {
      // Prevent copying of references
      const dupOperations = deepCopy(operations);
      isExecuteSuccess = applyOperations(document, dupOperations, user);
    } catch (e) {
      logger.error('apply operations failed.', document.docUuid, operations);
      isExecuteSuccess = false;
    }

    // execute operations failed
    if (!isExecuteSuccess) {
      const result = {
        success: false,
        error_type: 'execute_client_operations_error',
      };
      return Promise.resolve(result);
    }

    const appliedVersion = document.version;
    const operationsManager = OperationsManager.getInstance();
    operationsManager.addOperationsInBackground(doc_uuid, operations, appliedVersion, user).catch(() => {
      logger.error('Save operations to database error:', document.docUuid, operations);
    });

    // execute operations success
    const result = {
      success: true,
      version: appliedVersion,
    };
    return Promise.resolve(result);

  };

  applyPendingOperations = (document, results) => {
    for (let result of results) {
      const version = result.op_id;
      const operations = readSafeOperations(result.operations);
      if (operations === null) {
        logger.warn('Skipped unsafe pending document operations.', document.docUuid, version);
        // Advance the snapshot past the rejected log entry so it is not replayed again.
        document.version = version;
        document.meta.need_save = true;
        continue;
      }
      const user = { username: result.author };
      let isExecuteSuccess = false;
      try {
        isExecuteSuccess = applyOperations(document, operations, user);
      } catch (e) {
        logger.error('apply pending operations failed.', document.docUuid, version, operations);
        isExecuteSuccess = false;
      }

      if (isExecuteSuccess) {
        document.version = version;
        document.meta.need_save = true;
      }
    }
  };

  setCursorLocation = (params) => {
    const { doc_uuid, user, location, cursor_data } = params;

    // sync document's cursors
    const document = this.documents.get(doc_uuid);
    document && document.setCursor(user, location, cursor_data);
  };

  deleteCursor = (docUuid, user) => {
    const document = this.documents.get(docUuid);
    document && document.deleteCursor(user);
  };

}

export default DocumentManager;
