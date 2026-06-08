# MapGame 部署与数据说明

更新时间：2026-06-09

## 当前线上环境

- 域名：`https://map.suishouai.cn/`
- ECS：`42.121.160.237`
- 应用目录：`/srv/100agent/mapgame`
- systemd 服务：`mapgame.service`
- 后端端口：`127.0.0.1:8011`
- nginx 配置：`/etc/nginx/sites-available/mapgame`
- 环境变量：`/etc/mapgame/mapgame.env`
- SQLite 数据库：`/srv/100agent/mapgame/data/mapgame.sqlite`
- HTTPS：Let's Encrypt，证书路径 `/etc/letsencrypt/live/map.suishouai.cn/`

## 本次真实性修复

之前的 MVP 为了快速验证流程，存在几处测试逻辑：

- 发起挑战页只有写死地点列表，默认会创建到朝阳公园等预设地点。
- 公开挑战页有「模拟点亮」按钮，会写入 `source=demo`。
- 部署 smoke test 写过 `source=smoke` 数据。

本次修复后：

- 发起挑战必须通过高德 POI 搜索、手机当前位置或地图点选确定中心点。
- 公开挑战页移除模拟点亮按钮。
- 手动点亮接口 `/api/challenges/{id}/unlock` 默认禁用。
- 只有设置 `MAPGAME_ALLOW_MANUAL_UNLOCK=1` 时才允许手动点亮，供测试环境使用。
- 后台汇总增加 `unlock_source_breakdown` 和 `recent_unlocks`，能区分真实 GPS 和测试来源。

## 数据口径

真实点亮：

- 接口：`POST /api/challenges/{id}/position`
- 来源：`source=gps`
- 位置来源：浏览器 `navigator.geolocation.watchPosition`
- 坐标处理：浏览器 WGS84 坐标在后端转换为 GCJ-02 后匹配高德地图格子

测试点亮：

- 接口：`POST /api/challenges/{id}/unlock`
- 来源可能是 `demo`、`smoke`、`test` 或其他手动传入值
- 线上默认不开放

异常事件：

- `outside_area`：真实定位成功，但用户不在挑战范围内。
- `low_accuracy`：定位精度超过阈值。
- `too_fast`：速度超过阈值。

## 发布步骤

本地检查：

```bash
cd /Users/good/Documents/mapgame
.venv/bin/python -m pytest
cd frontend
npm run typecheck
npm run build
```

同步到 ECS：

```bash
rsync -av --delete \
  --exclude '.git/' \
  --exclude '.venv/' \
  --exclude 'frontend/node_modules/' \
  --exclude '.pytest_cache/' \
  --exclude '__pycache__/' \
  --exclude '*.pyc' \
  --exclude '.DS_Store' \
  --exclude '.env' \
  --exclude 'data/' \
  /Users/good/Documents/mapgame/ \
  root@42.121.160.237:/srv/100agent/mapgame/
```

远端刷新：

```bash
ssh root@42.121.160.237 '
  set -e
  cd /srv/100agent/mapgame
  .venv/bin/python -m pip install -r requirements.txt
  chown -R mapgame:mapgame /srv/100agent/mapgame
  systemctl restart mapgame
  systemctl status mapgame --no-pager
'
```

线上 smoke：

```bash
curl -fsS https://map.suishouai.cn/api/health
curl -fsS https://map.suishouai.cn/api/config
curl -fsS https://map.suishouai.cn/api/admin/summary
```
