# StateSync API

Base path: `/api`. Successful responses are `{ "data": ... }`. Failures are `{ "error": { "code", "message", "details?" } }`.

## Headers

| Header | Required for |
| --- | --- |
| `Authorization: Bearer <jwt>` | Everything except `health`, `auth/register`, `auth/login`, `auth/demo` |
| `X-Device-Id: <uuid>` | All writes, `state/:workspaceId`, `devices`, `ai/*`. The device must have been registered by the same sign-in |

## Status codes

`200` ok, `201` created, `204` no content, `400` validation, `401` unauthenticated or revoked, `403` unknown device or foreign session, `404` missing or not owned, `409` stale version, stale conflict, stale context or reused identifier, `422` invalid or incomplete state, `429` rate limited, `500` internal.

## Authentication

| Method and path | Body | Result |
| --- | --- | --- |
| `POST /auth/register` (local mode) | `{name,email,password}` | `{user,token}` |
| `POST /auth/login` (local mode) | `{email,password}` | `{user,token}` |
| `POST /auth/demo` | none | `{user,tokens:[a,b]}` temporary account with two independent sign-ins |
| `GET /auth/me` | | user |
| `POST /auth/device` | `{clientKey,name,type,browser,os}` | `{id,name}` |
| `POST /auth/logout` | | revokes this sign-in |

## Workspaces

| Method and path | Body |
| --- | --- |
| `GET /workspaces` | |
| `POST /workspaces` | `{name,description?,template:"sales"\|"blank"}` |
| `GET /workspaces/:id` | |
| `PATCH /workspaces/:id` | `{name?,description?}` |
| `DELETE /workspaces/:id` | |

## Sessions

| Method and path | Body |
| --- | --- |
| `GET /sessions` | |
| `POST /sessions` | `{workspaceId}` |
| `GET /sessions/:id` | |
| `PATCH /sessions/:id` | `{context?:{sequence,value},status?,pendingCount?}` owning device only |
| `POST /sessions/:id/recover` | `{localPendingCount?}` returns reconstruction, state, facts, summary |

## State

| Method and path | Body or query |
| --- | --- |
| `POST /state/sync` | `{workspaceId,operations[],context?,remainingCount?}` |
| `POST /state/snapshot` | `{workspaceId,label,expectedVersion}` saves a version |
| `GET /state/:workspaceId` | document, saved document, this device's context, open conflicts |
| `GET /state/:workspaceId/history` | `?limit=1..100&cursor=<id>` |
| `GET /state/:workspaceId/history/:snapshotId` | full snapshot |
| `POST /state/:workspaceId/restore` | `{snapshotId,expectedVersion}` |
| `GET /state/:workspaceId/pending` | per-device reported queue and cursor lag |

### Operation format

```json
{
  "operationId": "uuid",
  "baseVersion": 4,
  "createdAt": "2026-12-04T10:00:00.000Z",
  "changes": [
    {
      "path": "data.widgets.region-bar.title",
      "before": { "present": true, "value": "Profit by region" },
      "after": { "present": true, "value": "European profit" }
    }
  ]
}
```

Each result is `applied`, `partial`, `conflicted`, `noop` or `rejected`, with `duplicate: true` when the identifier was already processed.

## Conflicts

| Method and path | Body or query |
| --- | --- |
| `GET /conflicts` | `?workspaceId&status=OPEN\|RESOLVED` |
| `GET /conflicts/:id` | |
| `POST /conflicts/:id/resolve` | `{choice:"local"\|"remote"\|"manual",value?,observedRemote:{present,value}}` |

## Devices, activity, health, AI

| Method and path | Body or query |
| --- | --- |
| `GET /devices` | |
| `PATCH /devices/current/preferences` | `{preferences:{density,reducedMotion}}` |
| `DELETE /devices/:id` | revokes another device |
| `GET /activity` | `?limit&cursor&workspaceId` |
| `GET /health` | |
| `POST /ai/recovery-summary` | `{sessionId,localPendingCount?}` |
| `POST /ai/next-action` | `{sessionId,localPendingCount?}` |
| `POST /ai/conflict-explanation` | `{conflictId}` |

AI responses are `{text,source:"gemini"|"fallback",aiAvailable,notice}`.

## Socket.IO

Connect with `auth: { token, deviceId }`. Client events: `workspace:join` and `workspace:leave` with `{workspaceId}` and an acknowledgement. Server events, delivered only to the owning user: `workspace:updated`, `state:changed`, `sync:started`, `sync:completed`, `sync:failed`, `conflict:detected`, `conflict:resolved`, `device:connected`, `device:disconnected`.
