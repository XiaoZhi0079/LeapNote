# NoteHelper Cloudflare Sync API

## Authentication

所有同步请求需要在 `Authorization` header 中传递同步密钥：

```
Authorization: Bearer <one-time-sync-key-or-device-token>
```

## Endpoints

### POST /sync/push

推送本地变更到云端。

**Request Body:**

```json
{
  "items": [
    {
      "id": "outbox_1",
      "entityType": "card",
      "entityId": "card_1",
      "operation": "upsert",
      "payload": {
        "id": "card_1",
        "title": "产品上线准备",
        "goal": "Q2 完成产品公测发布",
        "status": "active",
        "colorStatus": "active",
        "currentNodeId": "node_1",
        "createdAt": "2026-05-11T00:00:00.000Z",
        "updatedAt": "2026-05-11T00:00:00.000Z",
        "sync": {
          "deviceId": "device_1",
          "revision": 1,
          "updatedAt": "2026-05-11T00:00:00.000Z",
          "deletedAt": null
        }
      }
    }
  ]
}
```

**Response:**

```json
{
  "acceptedIds": ["outbox_1"]
}
```

### POST /sync/pull

从云端拉取增量变更。

**Request Body:**

```json
{
  "cursor": "cursor_1"
}
```

**Response:**

```json
{
  "cursor": "cursor_2",
  "state": {
    "cards": [],
    "nodes": [],
    "edges": []
  }
}
```

### POST /devices/bind

绑定设备到同步空间。

**Request Body:**

```json
{
  "syncKey": "one-time-sync-key"
}
```

**Response:**

```json
{
  "deviceId": "device_1",
  "syncSpaceId": "space_1"
}
```

## Entity Types

- `card` - 卡片
- `node` - 画板节点
- `edge` - 画板连线

## Operations

- `upsert` - 创建或更新
- `trash` - 移到回收站
- `restore` - 从回收站恢复
- `permanentDelete` - 永久删除

## Error Handling

所有错误返回标准格式：

```json
{
  "error": {
    "code": "UNAUTHORIZED",
    "message": "Invalid sync key"
  }
}
```

错误码：
- `UNAUTHORIZED` - 认证失败
- `INVALID_PAYLOAD` - 请求格式错误
- `CONFLICT` - 版本冲突（使用 last-write-wins 策略）
- `RATE_LIMITED` - 请求过于频繁
