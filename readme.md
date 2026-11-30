# SDoc server
> A sync op server for sdoc-editor

## Locale test

Node.js 16 or newer is required.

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

Seahub API requests do not follow redirects. Set `seahub_service_url` (or
`SEAHUB_SERVICE_URL`) to the final Seahub service URL.

SDoc 2.0 continues to load document and whiteboard content using download links
returned by the authenticated Seahub API. The file server may use a different
origin. These links must use HTTP or HTTPS without embedded credentials; content
downloads do not follow redirects or receive the Seahub authorization token.

Operation-log queries use MySQL prepared statements through `mysql2`.
