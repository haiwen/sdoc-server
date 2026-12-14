import jwt from 'jsonwebtoken';
import { SEADOC_PRIVATE_KEY } from '../config/config';
import logger from '../loggers';

const EVENT_PERMISSIONS = new Map([
  ['join-room', 'r'],
  ['leave-room', 'r'],
  ['sync-document', 'r'],
  ['update-cursor', 'r'],
  ['user-updated', 'r'],
  ['reload-image', 'r'],
  ['mouse-location-updated', 'r'],
  ['update-document', 'rw'],
  ['server-error', 'rw'],
  ['elements-updated', 'rw'],
  ['server-volatile-broadcast', 'rw'],
]);

export default function(socket, next) {
  const { token } = socket.handshake.auth || {};
  try {
    const decoded = jwt.verify(token, SEADOC_PRIVATE_KEY, { algorithms: ['HS256'] });
    const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
    const isNonEmptyString = (value) => typeof value === 'string' && value.trim() !== '';
    if (!decoded || typeof decoded !== 'object' ||
        !hasOwn(decoded, 'file_uuid') || !isNonEmptyString(decoded.file_uuid) ||
        !hasOwn(decoded, 'username') || !isNonEmptyString(decoded.username) ||
        !hasOwn(decoded, 'permission') || !['r', 'rw'].includes(decoded.permission) ||
        !hasOwn(decoded, 'exp') || !Number.isFinite(decoded.exp) ||
        (hasOwn(decoded, 'token_type') && decoded.token_type !== 'collaboration')) {
      throw new Error('Invalid collaboration token');
    }

    socket.docUuid = decoded.file_uuid;
    socket.docName = hasOwn(decoded, 'filename') ? decoded.filename : undefined;
    socket.userInfo = {
      username: decoded.username,
      permission: decoded.permission,
      name: hasOwn(decoded, 'name') ? decoded.name : undefined,
      avatar_url: hasOwn(decoded, 'avatar_url') ? decoded.avatar_url : undefined
    };
    socket.payload = Object.freeze(Object.assign(Object.create(null), decoded));
    socket.authToken = token;

    const disconnectExpired = () => {
      if (socket.disconnected) return;
      socket.emit('token-expired', { error_type: 'token_expired' });
      socket.disconnect();
    };

    socket.use((packet, next) => {
      const [event] = packet;
      const lastArgument = packet[packet.length - 1];
      const callback = typeof lastArgument === 'function' ? lastArgument : undefined;
      const params = packet[1] === undefined || typeof packet[1] === 'function' ? {} : packet[1];
      const requiredPermission = EVENT_PERMISSIONS.get(event);
      let error;
      if (decoded.exp * 1000 <= Date.now()) {
        error = 'token_expired';
      } else if (socket.disconnected) {
        error = 'permission_denied';
      }
      if (!error && !requiredPermission) {
        error = 'unsupported_event';
      }
      if (!error && (!params || typeof params !== 'object' || Array.isArray(params))) {
        error = 'invalid_params';
      }
      if (!error && (
        (Object.prototype.hasOwnProperty.call(params, 'doc_uuid') && params.doc_uuid !== socket.docUuid) ||
        (requiredPermission === 'rw' && socket.payload.permission !== 'rw')
      )) {
        error = 'permission_denied';
      }
      if (error) {
        callback && callback({ success: false, error_type: error });
        if (error === 'token_expired') disconnectExpired();
        return;
      }

      // Normalize legacy callback-only events without wrapping their listeners.
      packet.splice(1, packet.length - 1, params, callback);
      next();
    });

    // Expiration also ends read access for idle room subscribers.
    let expirationTimer;
    const checkExpiration = () => {
      const remaining = decoded.exp * 1000 - Date.now();
      if (remaining <= 0) {
        disconnectExpired();
        return;
      }
      expirationTimer = setTimeout(checkExpiration, Math.min(remaining, 2147483647));
      expirationTimer.unref();
    };
    socket.once('disconnect', () => clearTimeout(expirationTimer));
    checkExpiration();
  } catch (err) {
    logger.debug(err.message);
    if (err.name === 'TokenExpiredError') err.data = { code: 'token_expired' };
    next(err);
    return;
  }
  next();
}
