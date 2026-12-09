import axios from 'axios';
import fs from 'fs';
import FormData from 'form-data';
import jwt from 'jsonwebtoken';
import { SEADOC_PRIVATE_KEY, SEAHUB_SERVER } from '../../../config/config';
import { encodePathSegment } from '../../../utils/seahub-url';

axios.defaults.timeout = 60 * 1000;

class SeaServerAPI {
  generateJwtToken = (exdrawUuid, username, permission = 'rw') => {
    // TODO: update file_uuid to doc_uuid
    let payload = {
      exp: Math.floor(Date.now() / 1000) + (5 * 60),
      permission,
      file_uuid: exdrawUuid,
      token_type: 'service',
    };
    if (username) {
      payload.username = username;
    }
    const token = jwt.sign(payload, SEADOC_PRIVATE_KEY, { algorithm: 'HS256' });

    return token;
  };

  getConfig = (exdrawUuid, username, permission = 'rw') => {
    const accessToken = this.generateJwtToken(exdrawUuid, username, permission);
    const config = {
      baseURL: SEAHUB_SERVER,
      allowAbsoluteUrls: false,
      maxRedirects: 0,
      headers: { 'Authorization': 'Token ' + accessToken },
    };

    return config;
  };

  getSceneDownloadLink = (exdrawUuid) => {
    const config = this.getConfig(exdrawUuid, undefined, 'r');
    const url = '/api/v2.1/exdraw/download-link/' + encodePathSegment(exdrawUuid) + '/';

    return axios.get(url, config);
  };

  getSceneContent = (exdrawUuid) => {
    const config = this.getConfig(exdrawUuid, undefined, 'r');
    const url = '/api/v2.1/exdraw/content/' + encodePathSegment(exdrawUuid) + '/';
    return axios.get(url, config);
  };

  saveSceneContent = (exdrawUuid, docData, lastModifyUser) => {
    const uploadLink = '/api/v2.1/exdraw/upload-file/' + encodePathSegment(exdrawUuid) + '/';
    const formData = new FormData();
    formData.append("file", fs.createReadStream(docData.path));
    formData.append("last_modify_user", lastModifyUser);
    const config = this.getConfig(exdrawUuid);

    return axios.post(uploadLink, formData, config);
  };

}

const seaServerAPI = new SeaServerAPI;

export default seaServerAPI;
