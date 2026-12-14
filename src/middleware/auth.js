import jwt from 'jsonwebtoken';
import logger from '../loggers';
import { SEADOC_PRIVATE_KEY } from '../config/config';
import { getDocUuidFromUrl } from '../utils';

const auth = (req, res, next) => {
  const authorization = req.headers.authorization;
  if (!authorization || !authorization.split(' ')[1]) {
    res.status(403).send({"error_msg": 'You don\'t have permission to access.'});
    return;
  }

  const token = authorization.split(' ')[1];
  jwt.verify(token, SEADOC_PRIVATE_KEY, {algorithms: ['HS256']}, function(err, decoded) {
    if (err || !decoded) {
      logger.error(err ? err.message : 'Invalid token payload');
      if (err && err.name === 'TokenExpiredError') {
        res.status(403).send({"error_msg": 'Token expired.'});
        return;
      } else {
        res.status(403).send({"error_msg": 'You don\'t have permission to access.'});
        return;
      }
    }

    const doc_uuid = getDocUuidFromUrl(req.originalUrl);
    // Only the explicit system info endpoint accepts an unbound administrator token.
    const isSystemInfoRequest = (req.method === 'GET' || req.method === 'HEAD') &&
      /^\/api\/v1\/docs\/system\/info\/?$/i.test(req.path);

    // Read claims as own properties only. A polluted Object.prototype must not
    // be able to satisfy the admin/file_uuid checks.
    const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
    const isAdmin = hasOwn(decoded, 'admin') && decoded.admin === true;
    const fileUuid = hasOwn(decoded, 'file_uuid') ? decoded.file_uuid : undefined;
    const isAuthorized = isSystemInfoRequest
      ? isAdmin
      : doc_uuid && fileUuid === doc_uuid;
    if (!isAuthorized) {
      logger.info('Token does not authorize access to the requested document or system endpoint');
      res.status(403).send({"error_msg": 'You don\'t have permission to access.'});
      return;
    }

    // write jwt token to the req object as a null-prototype, frozen payload
    req.payload = Object.freeze(Object.assign(Object.create(null), decoded));
    next();

  });
};

export default auth;
