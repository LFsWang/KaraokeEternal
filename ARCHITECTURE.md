# Karaoke Eternal 技術架構筆記

> 魔改用架構筆記,基於 2026-07 的 codebase 整理。

## 全貌

```
┌─────────────────────────── Node.js 主進程 ────────────────────────────┐
│  main.ts ──動態 import──▶ serverWorker.ts (Koa + socket.io + SQLite 寫入) │
│     │ fork(IPC)                                                        │
│     ├──▶ scannerWorker.ts  (媒體掃描,SQLite 唯讀,寫入走 IPC 回主進程)   │
│     └──▶ watcherWorker.ts  (fs.watch 監看媒體資料夾 → 觸發重掃)          │
└────────────────────────────────────────────────────────────────────────┘
                    ▲  HTTP (REST + 媒體串流) / socket.io 單一 'action' 事件
        ┌───────────┴───────────┬─────────────────────┐
   手機遙控端 (React SPA)   其他觀眾手機          Player 頁(接電視的瀏覽器,
   /library /queue /account                      admin 帳號,/player)
```

**技術棧**:Node 24+(內建 `node:sqlite`)、Koa 3、socket.io 4、React 18 + Redux Toolkit 2、webpack 5、TypeScript。

## 核心慣例:Redux Action 就是通訊協定

- client ↔ server:socket.io 只有一個 `'action'` 事件,payload 是 `{ type, payload, meta }`。
  type 以 `server/` 開頭的 action 被 `src/store/socketMiddleware.ts` 送往 server;server 廣播的 action 直接 dispatch 進 store。
- 進程間(main ↔ scanner/watcher):`server/lib/IPCBridge.ts` 同格式,支援 req/res(`_SUCCESS`/`_ERROR` 後綴)。
- action type 常數集中於 `shared/actionTypes.ts`,共用型別於 `shared/types.ts`。
- **新增功能的標準路徑:加 actionType → server 模組 `socket.ts` 加 handler → client slice 加 reducer。**

## Server 端(`server/`)

| 模組 | 職責 |
|---|---|
| `User` | 登入/JWT(httpOnly cookie `keToken`,無過期時間)、argon2 密碼(相容 bcrypt 自動升級)、頭像 |
| `Rooms` | 房間 CRUD、密碼、open/closed、role 准入;每房對應 socket.io room `ROOM_ID_<id>` |
| `Queue` | 點歌佇列,以 `prevQueueId` linked list 維護順序;非 admin 只能動自己的歌 |
| `Library` | artists+songs 正規化曲庫、帶版本號記憶體 cache(handshake 帶版本避免重推)、star 星號 |
| `Media` | media 表 CRUD、媒體串流(zip 解壓、`koa-range` 處理 seek)、isPreferred 多版本擇優 |
| `Scanner` | 子進程掃描:`getFiles` 遞迴 → `music-metadata` 讀 duration/ReplayGain → `MetaParser`(ctx-compose + json-e,資料夾可放 `_kes.v2.json` 自訂)解析檔名 |
| `Prefs` | 全域偏好(`prefs` 表 key/JSON)、媒體路徑管理、JWT key |
| `Player` | 無 DB,純轉發:遙控端 `PLAYER_REQ_*` → 房間廣播 `PLAYER_CMD_*` |

- **DB**:SQLite(`node:sqlite`,同步 API),migrations 在 `server/lib/schemas/NNN-name.sql`(`-- Up`/`-- Down`)。
  主要表:`artists / songs / media / paths / queue / rooms / users / roles / prefs / artistStars / songStars`。
  寫入集中主進程(WAL),scanner 唯讀,scanner 寫入需求走 IPC(`LIBRARY_MATCH_SONG`、`MEDIA_ADD/UPDATE/REMOVE`)。
- **角色**:admin / player / standard / guest;JWT payload 簡化為 `isAdmin`/`isGuest`。
- 掃描完成 → `Media.cleanup()`(孤兒清理 + VACUUM)→ `pushQueuesAndLibrary(io)`。

## Client 端(`src/`)

- 路由(react-router 7,`src/components/App/Routes/Routes.tsx`):
  - `/library` 曲庫(react-window 虛擬清單 + AlphaPicker;搜尋用 fast-fuzzy,selector 在 `src/routes/Library/selectors/getSearchResults.ts`)
  - `/queue` 輪唱佇列(client 端 `getRoundRobinQueue` selector 重排成每人輪流 + FLIP 動畫)
  - `/account` 登入 / first-run / admin 管理(Rooms/Users/Prefs)
  - `/player` 播放器(lazy load,僅 admin,動態注入 `player`/`playerVisualizer` slices)
- **Store**(`src/store/`):RTK 2 `combineSlices` + lazy inject。
  - `redux-optimistic-ui`:只包 `queue`、`userStars`(讀取需 `ensureState()`);socketMiddleware 依 server ack 附 COMMIT/REVERT。
  - `redux-persist`:只存 `user` slice。
  - `redux-throttle`:搜尋 350ms、音量/選項 200ms、player 狀態回報 1s。
- **CSS Modules**(webpack 規則排除 `*global.css`)+ 單一深色主題(`src/styles/variables.css` 以 `--hue-blue`/`--hue-pink` 推導)。

## 播放器媒體管線(`src/routes/Player/`)

- 格式分派(`components/Player/Player.tsx`):
  - `cdg` → `CDGPlayer`(cdgraphics 渲染 canvas,以 `<audio>.currentTime` 同步,forceKey 去背 + backdrop)
  - `mp4` → `MP4Player`(一般 `<video>`)或 `MP4AlphaPlayer`(gl-chromakey WebGL 去背,由 path prefs `isVideoKeyingEnabled` 決定)
- 音訊統一走 Web Audio:`createMediaElementSource` → GainNode(音量 × ReplayGain)→ destination;同 source 分接 butterchurn 視覺化。
- 遠端指令:play / pause / next / replay / volume / options(cdgAlpha、cdgSize、mp4Alpha、visualizer)。無 pitch/tempo。
- Player 每 1s 回報 `PLAYER_EMIT_STATUS` → server 記錄並廣播 `PLAYER_STATUS`。
- 媒體串流:`GET /api/media/:mediaId?type=cdg|audio|video`(任何登入使用者,2026-07 為 /watch 放寬,原 admin only);client 不知道 relPath。
- **顯示圖層**(由下往上):butterchurn visualizer(音訊反應式 WebGL 動態背景,只在 cdg 或 mp4 去背時啟用)→ backdrop 毛玻璃墊片(定位在歌詞 contentBounds 後,`cdgAlpha`/`mp4Alpha` 控制模糊壓暗)→ 歌詞 canvas(CDG 用 cdgraphics `forceKey` 摳背景色;mp4 去背用 gl-chromakey 自動偵測 key 色,由 path pref `isVideoKeyingEnabled` 決定)→ `PlayerTextOverlay`(**狀態文字非歌詞**:UP NOW / 佇列空 / 錯誤 / 首次播放鍵——播放鍵同時是繞過瀏覽器 autoplay 限制的使用者手勢)。歌詞本體在 CDG 圖形檔或燒在影片裡,app 不自己畫。

## 點歌資料流

1. Library 點歌 → dispatch `server/QUEUE_ADD`(`meta.isOptimistic`)
2. socketMiddleware:本地樂觀插入 + emit;server 驗證寫 DB → ack → 房間廣播 `QUEUE_PUSH`(整包權威資料)
3. 各 client 整包覆蓋;player 在等歌時自動接播

## 開發

- `npm run dev`(tsx watch,port 3000,webpack HMR 掛同一 Koa)
- `npm test`(vitest)/ `npm run typecheck` / `npm run lint`
- DB 檔:`{KES_PATH_DATA}/database.sqlite3`

## 分支策略

- `main`:**鏡像上游 bhj/KaraokeEternal,永不直接修改**;同步上游用
  `git fetch upstream && git checkout main && git merge --ff-only upstream/main`。
- `mod`:**長期維護分支**,所有 fork 功能都在這裡;新功能開 feature branch 合進 `mod`。
  吸收上游更新時把 `main` merge 進 `mod`。Docker image 也從 `mod` 發布(見下)。

## 魔改功能(fork 新增)

### 歌曲縮圖(2026-07,經 code review 重構)

- `server/lib/Thumbnails.ts`:掃描時用系統 ffmpeg 抽 mp4 影格(25% 處,480px 寬 jpg)。
  存於 `{KES_PATH_DATA}/thumbnails/{mediaId}.jpg`(可用 `KES_PATH_THUMBNAILS` 覆寫)——
  **刻意放在媒體庫外**,因為媒體資料夾會被同步工具鏡像、外來檔案會被清除。
  tmp+rename 原子寫入、ffmpeg 60s timeout;縮圖 mtime 蓋成來源檔 mtime,`isFresh()` 以此
  判斷新鮮度(容差 2s,遷就粗粒度檔案系統)→ 來源檔更新會自動重生成、重掃冪等。
- `FileScanner.thumbnail()`:新增/既有 media 都補縮圖;無 ffmpeg 只警告一次不中斷。
- **縮圖版本化**:`Library.get()`/`getSong()` 在 songs payload 附 `thumbnail: "{mediaId}-{mtimeMs}" | null`
  (`Thumbnails.getIndex()` 一次讀目錄建索引);client URL 帶 `?v=`,endpoint 回
  `Cache-Control: private, max-age=86400, immutable`。無縮圖的歌 client 不發請求。
- `Library.get()` 改為一列一 media + JS 分組(`buildSongEntity`),代表 media 依
  isPreferred DESC → path priority → mediaId 決定,與 thumbnail endpoint 的選擇一致;
  `Media.setPreferred` 後會 invalidate library cache。
- `GET /api/song/:songId/thumbnail`(`server/Library/router.ts`):任何登入使用者可用;
  先 open 再串流(檔案可能被並行清理);`Media.cleanup()` 清孤兒縮圖與過期 tmp。
- 共用元件 `src/components/SongThumbnail`(loading/error 狀態,version 變更以 key 觸發
  remount 重試;**fallback 是 overlay 而非把 img display:none —— lazy 圖片被 display:none
  會沒有 box、永不載入**)與 `src/components/FolderChip`。
- `SongItem`/`QueueItem` 皆顯示縮圖與資料夾 chip(佇列頭像已改為歌曲縮圖,點歌人名字
  仍以文字顯示);payload 帶 `folder: string`(代表 media 的 relPath 最內層資料夾,
  根目錄 fallback 用媒體路徑資料夾名)。**隱私不變量:client 只拿得到 chip 上顯示的
  這一個資料夾名,relPath/path 不外洩**;`SongInfo`(admin)顯示完整資料夾階層,
  relPath 的 split 邏輯與 server 共用 `shared/relPath.ts`。
- **資料夾納入搜尋**(`selectors/songSearch.ts`):song searcher keySelector 回傳
  `[title, folder]`(fast-fuzzy 多 key),搜遊戲/作品/品牌名即可找到歌。**只索引畫面
  可見資訊**(設計決策:多副本歌曲的非代表 media 資料夾不納入;根目錄 fallback 名稱
  可搜,與 chip 顯示一致)。searcher 以 WeakMap 依 slice identity 快取、有搜尋字串才
  lazy 建構(library push/prefer-toggle 不會在非搜尋時重建 trie)。`returnMatchData`
  的命中 key(`match.original`)與區間會傳回 UI:命中原因是 folder 時 chip 以 `<mark>`
  精準標示區間(模糊、大小寫不同的命中也有)。**搜尋大小寫不敏感為設計不變量**
  (fast-fuzzy `ignoreCase` + query 預先 lowercase;區間已 denormalize 回原字串座標)。
- `server/lib/cli.ts`:子進程(`KES_CHILD_PROCESS`)直接採用 `KES_ENV_JSON` 不重跑 yargs;
  `main.ts` fork 時 spread `process.env`(否則 scanner 無 PATH 找不到 ffmpeg)。

### 觀看頁 /watch(follower,2026-07)

- 場景:現場電視接主 player,其他螢幕(如 Discord 直播機)開 `/watch` 唯讀跟播;容許秒級延遲。
- **零新 socket action**:`status`/`queue` slice 本來就是全域廣播(`PLAYER_STATUS` ~1Hz 含
  queueId/isPlaying/position;`QUEUE_PUSH` 含 mediaId),follower 純讀 state 驅動本地 `<video>`:
  `status.queueId → queue.entities[].mediaId → <video src>`;isPlaying 對應 play/pause。
- **兩層同步**(實測穩態 ±0.2s 內):外插 player 即時位置(回報位置 + status 年齡)後算漂移;
  >1.5s 才 hard seek(帶 `SEEK_LEAD` 補 seek 延遲、5s 冷卻防 stall→seek 風暴,涵蓋中途加入/replay);
  0.15~1.5s 用 `playbackRate` 微調(±8%,比例增益,瀏覽器保持音高)無感收斂——避免頻繁 seek
  造成畫面跳動,但開播載入延遲會在幾秒內追平;暫停時直接對齊 `status.position`(靜止畫面
  seek 不可見),兩邊從同一幀恢復。
- 元件:`src/routes/Watch/`(WatchView 骨架仿 PlayerView 但不注入 player slices;WatchPlayer
  純 `<video>` 無 Web Audio/visualizer/去背;WatchUpNow 開場 5s 顯示歌名/歌手/點歌人後淡出,
  show/hide 殼與 player 的 UpNow 共用 `components/AutoHideTransition`)。
  進頁需點大播放鍵(autoplay 手勢;播放中被瀏覽器擋下會出 RESUME 鍵重取手勢);
  音量/全螢幕皆本地,不 emit;閒置 3s 藏控制列與游標(利於擷取);導覽列入口開新視窗。
- Server 端配合:media 串流 GET 開放給登入使用者但**限定自己房間佇列中的 media**
  (admin 不受限;拿房間密碼的 guest 也無法枚舉整個曲庫);`/prefer` 仍 admin;
  `PLAYER_EMIT_STATUS`/`PLAYER_EMIT_LEAVE` 加 isAdmin 守門(非 admin 永遠不會污染
  `_lastPlayerStatus`/`isPlayerPresent`);serverWorker SPA fallback 加 `watch`。
- v1 不做:CDG 跟隨(顯示 FORMAT NOT SUPPORTED)、ReplayGain(`video.volume` 無法 >1)、
  koa-range 磁碟讀取放大優化(它把整個 stream 從頭讀起丟棄到 start;follower seek 少,
  留給之後的預覽功能一起修——預覽是 seek 密集型)。

### Docker 發布(2026-07)

- 上游 `radrootllc/karaoke-eternal` 的 Dockerfile **未開源**;本 fork 自建
  `Dockerfile`(node:24-alpine multi-stage,runtime 加 `ffmpeg`/`tini`/`tzdata`),
  介面與官方相容:`/config` volume、port 8080、`PUID`/`PGID`(app 在 main.ts 自行
  setgid/setuid 降權,不需 s6)。
- `.dockerignore` 要保守:client build 會 import `CHANGELOG.md`(About 頁)與
  `docs/assets/fonts`(webpack alias),不能整包排除。
- CI:`.github/workflows/docker.yml` 推 `ghcr.io/lfswang/karaoke-eternal`
  (linux/amd64;**push `mod` → `latest`**、tag `v*`、branch、sha;`main` 不觸發)。
  首次發布後記得到 GitHub Packages 把 package 設為 public,否則另一台裝置要
  `docker login ghcr.io` 才拉得到。
- 範例 compose:`docker-compose.example.yml`(媒體掛 `/mnt/karaoke:ro`,
  縮圖/資料庫都在 `/config`)。
