# API

The complete description is in [openapi.json](openapi.json). Outside production the API also shows it at `/api/docs` on its own port (http://localhost:4100/api/docs).

- Base path: `/api/v1`. Send `Authorization: Bearer <access token>`.
- Lists: `{ items, total, page, pageSize }`, with `page` and `pageSize` as query parameters.
- Errors: `{ statusCode, code, message, errors? }`, where `errors` holds `{ path, message }` per field.

| Status | Meaning |
|---|---|
| 401 | Not signed in, or the token has expired: call `/auth/refresh` |
| 403 | No permission |
| 404 | Not found, or not visible to this user |
| 409 | Not possible in the current state, or changed by someone else |
| 422 | Invalid input: see `errors` |
| 429 | Too many requests |

## Sign in

`POST /auth/login` with `{ username, password }` returns `{ accessToken, user }` and sets the refresh token as an httpOnly cookie. `POST /auth/refresh` returns a new access token and replaces the cookie. A refresh token works once; using it again ends the session.

## A request from start to end

1. `GET /ppl-types`, then `GET /ppl-types/{id}/form` for the fields.
2. `POST /ppl` saves a draft and returns its number.
3. `PUT /ppl/{id}` saves changes. Send the `lockVersion` you received; 409 means someone else saved first.
4. Upload documents (below).
5. `POST /ppl/{id}/submit`.
6. Approvers: `GET /ppl/inbox`, then `POST /ppl/{id}/decision` with `{ decision: "APPROVED" | "REVISION" | "REJECTED", comment }`.
7. Head office: `PUT /ppl/{id}/realisation`.

## Upload a file

1. `POST /files/uploads` with `{ pplId, category, filename, mimeType, size, sha256 }`. Add `replacesAttachmentId` for a new version.
2. The answer has `mode`:
   - `single`: `PUT` the file to `url` with exactly the given `headers`.
   - `multipart`: `PUT` each part of `partSize` bytes to `partUrls[n]`, and keep the `ETag` response header.
3. `POST /files/uploads/{fileId}/confirm`; for multipart with `{ parts: [{ partNumber, etag }] }`.

`GET /files/attachments/{id}/url?inline=true` returns a short-lived download URL.
