# 点亮挑战 MVP

一个 H5 地图点亮挑战原型：React/Vite 静态前端 + Python/FastAPI + SQLite。

## 缺什么

真实高德地图需要两个值：

- `AMAP_KEY`：高德开放平台 Web端 JS API Key
- `AMAP_SECURITY_CODE`：对应的安全密钥 securityJsCode

没有这两个值也能运行，应用会进入模拟地图模式，创建挑战、排行榜、后台都能测试。

## 本地运行

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

cd frontend
npm install
npm run build
cd ..

cp .env.example .env
uvicorn backend.app.main:app --reload --host 0.0.0.0 --port 8000
```

打开：

- 应用：http://127.0.0.1:8000
- API 健康检查：http://127.0.0.1:8000/api/health

注意：桌面本地模拟可以直接用上面的地址。手机真实 GPS 点亮需要 HTTPS 域名或安全上下文；普通局域网 `http://手机访问MacIP:8000` 可能无法申请浏览器定位权限。

iPhone Safari 如果点击开始后直接显示 `User denied Geolocation`，不一定是用户刚刚点了拒绝，也可能是系统或站点权限已经处于拒绝状态。排查顺序：

1. iPhone「设置」->「隐私与安全性」->「定位服务」确认总开关已开启。
2. iPhone「设置」->「Safari」->「位置」确认不是拒绝。
3. Safari 打开 `map.suishouai.cn` 后，在地址栏左侧 `aA` / 网站设置里检查位置权限，改为允许或询问。
4. 刷新页面后重新点击「开始点亮」。
5. 如果从微信打开，先用右上角菜单在 Safari 中打开，再测试。

开发前端时可单独运行：

```bash
cd frontend
npm run dev
```

Vite 会把 `/api` 代理到 `http://127.0.0.1:8000`。

## 高德配置

登录高德开放平台后创建应用和 Key：

1. 打开 https://console.amap.com/dev/key/app
2. 创建应用
3. 添加 Key，服务平台选 `Web端(JS API)`
4. 复制 Key 和安全密钥
5. 写入 `.env`

```bash
AMAP_KEY=你的Key
AMAP_SECURITY_CODE=你的安全密钥
```

重启后端即可。

坐标说明：挑战中心按高德地图/POI 坐标保存；手机浏览器 GPS 上报后，后端会在中国大陆范围内转换到高德坐标再判断格子，避免真实手机定位和高德地图显示偏移。

## 数据真实性

当前公开版本默认只允许 GPS 点亮：

- 真打卡：`/api/challenges/{id}/position`，来源为 `gps`，由浏览器真实定位上报。
- 测试点亮：`/api/challenges/{id}/unlock`，默认关闭，只在设置 `MAPGAME_ALLOW_MANUAL_UNLOCK=1` 时开放。
- 后台 `/api/admin/summary` 会返回 `unlock_source_breakdown` 和 `recent_unlocks`，用于区分 `gps`、`demo`、`smoke`、`test` 等来源。

发起挑战页不再使用写死地点下拉框。用户必须通过高德 POI 搜索、手机当前位置或地图点击选定挑战中心。

## 临时线上部署

当前临时部署入口：

- 域名：https://map.suishouai.cn/
- ECS：`42.121.160.237`
- 代码目录：`/srv/100agent/mapgame`
- systemd：`mapgame.service`
- 运行端口：`127.0.0.1:8011`
- nginx 站点：`/etc/nginx/sites-available/mapgame`
- 环境变量：`/etc/mapgame/mapgame.env`
- SQLite：`/srv/100agent/mapgame/data/mapgame.sqlite`

线上不配置 `MAPGAME_ALLOW_MANUAL_UNLOCK`，避免测试按钮或接口污染真实打卡数据。

## 测试

```bash
pytest
cd frontend
npm run typecheck
npm run build
```
