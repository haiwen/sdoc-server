# SDoc server
> A sync op server for sdoc-editor

## Locale test

1. Create a folder called "config"
2. Create a new config.json file under the folder config
3. Add configuration content
```
{
  "seahub_service_url": "http://127.0.0.1:8000", // optional, default is http://127.0.0.1:8000
  "server_port": 7070,
  "save_interval": 10000,
  "private_key": "M@O8VWUb81YvmtWLHGB2I_V7di5-@0p(MF*GrE!sIws23F",
  "host": "db",
  "user": "root",
  "password": "db_dev",
  "database": "seahub",
  "port": "3306",
  "connection_limit": 5
}

```

**Development test**
```
> npm run start
```

**Deployment test**
```
> npm run build
> npm run serve
```

## HTTP request limits

Node.js 16 or newer is required. HTTP requests are limited before body parsing and
authentication. The default is 600 requests per client IP per 60 seconds. Requests
over the limit receive HTTP 429, a `Retry-After` header and
`{"error_code":"rate_limit_exceeded"}`. CORS preflight requests do not consume the limit.

These settings can be supplied in the JSON configuration file or overridden by
environment variables:

| JSON setting | Environment variable | Default |
| --- | --- | --- |
| `rate_limit_window_ms` | `RATE_LIMIT_WINDOW_MS` | `60000` |
| `rate_limit_max` | `RATE_LIMIT_MAX` | `600` |
| `trust_proxy` | `TRUST_PROXY` | `loopback, uniquelocal` |

The window and request count must be positive integers. By default, Express trusts
loopback, RFC 1918 private IPv4, and IPv6 unique-local addresses as proxies. The
reverse proxy must sanitize incoming forwarding headers, and access to the backend
port should be restricted to trusted proxies. If the default ranges include other
clients that can reach the server, set `trust_proxy` to the actual proxy IP addresses
or CIDRs. For a direct deployment, disable proxy trust with `"trust_proxy": false`
in JSON or `TRUST_PROXY=false` in the environment.

Counters are stored in each server process. Deployments with multiple instances
need a shared limiter at the reverse proxy for an aggregate limit. Socket.IO traffic
uses a separate request handler and is outside this HTTP limit.

Seahub API requests do not follow redirects. Set `seahub_service_url` (or
`SEAHUB_SERVICE_URL`) to the final Seahub service URL.

SDoc 2.0 continues to load document and whiteboard content using download links
returned by the authenticated Seahub API. The file server may use a different
origin. These links must use HTTP or HTTPS without embedded credentials; content
downloads do not follow redirects or receive the Seahub authorization token.

Operation-log queries use MySQL prepared statements through `mysql2`.
