# momoBOOK 排錯、選配精簡 Google Play 與原廠還原參考

## 1. 常見卡關與排錯對照

| 現象 | 根因 | 解法 |
| :--- | :--- | :--- |
| 點兩輪角落完全沒反應 | ① 點在白色邊框外而非灰色螢幕內側<br>② 第三下誤點成「右上」而非「右下」<br>③ 已經點過「下一步」離開第一頁 | 系統重置回到第一頁「歡迎進入 momoBOOK 的世界」，點灰色螢幕內側：**右上 → 左下 → 右下** ×2（間隔約 0.5 秒）。 |
| Mac `ioreg` 完全看不到 `momoBOOK` | 使用了純充電線（無資料線芯）或僅供電孔 | 更換確定能傳資料的 USB 線並插在資料孔。 |
| Mac 看到 `idVendor=8711 (0x2207), idProduct=7` 但 `adb devices` 為空 | 目前為純 MTP 傳檔模式，尚未啟用工程模式 ADB | 依 Phase 1.1 進 MMI 工程模式後，`idProduct` 會變為 `6` 且 `adb devices` 立即出現。 |
| Apple Silicon Mac 執行 `rkdeveloptool rd 3` 進 Maskrom 後找不到裝置（`!registered`） | Apple Silicon USB-C 控制器直連 Rockchip BootROM 列舉問題 | 改透過外接 **USB 2.0 Hub**（或 USB-A 轉 USB-C 線接在 Hub 上）連接即可穩定辨識 `0x2207:0x350a Maskrom`。 |
| 傳統 `rkdeveloptool rl` 讀 `boot_b` 全為 `0xCC` | 原廠 U-Boot 與官方未修補 `usbplug` 啟用 32 MiB Read Secure Mode | 改用 `scripts/pack_loader.cpp` 修補 `rk356x_usbplug_v1.17.bin`（`0xa0a4`、`0xa1a4` → NOP），透過 Maskrom `rkdeveloptool db` 載入 RAM-only Loader。 |
| 黑白版 (`A03`) vs 彩色版 (`A06`) 差異 | 彩色版多了 `security`/`waveform` 分區導致 `/dev/block/mmcblk2p*` 編號偏移（`boot_b` 為 `p13` 而非 `p12`） | 永遠以 `rkdeveloptool ppt` 讀出的實機 GPT LBA 為準（實測兩者 `boot_b` LBA 皆在 `0x44000` / 196608 sectors，仍須每次核對）。 |
| Magisk 模組與 `service.sh` 開機沒執行（logcat 顯示 `Magisk environment incomplete, abort`） | 離線 `magiskboot` 修補後尚未建立 `/data/adb/magisk/` 環境檔 | 將 APK 內全部原生執行檔與 `.sh` 複製到 `/data/adb/magisk/`，並執行 `chown -R 0:0`、`chmod -R 755`、`chcon -R u:object_r:system_file:s0`。 |
| `service.sh` 掛載 ZRAM 開機無效 | 未用絕對路徑或 `swapon` 參數位置不符 Toybox | 改為背景 `sleep 2` 並使用 `/system/bin/mkswap /dev/block/zram0` 與 `/system/bin/swapon -p 32767 /dev/block/zram0`（`-p` 在裝置前）。 |
| 同時裝多個桌面時 `cmd package set-home-activity` 後仍出現選擇器 | Android 11 需同步更新 `android.app.role.HOME` | 執行 `cmd role add-role-holder --user 0 android.app.role.HOME <pkg>`；確定保留目標桌面後移除不用的舊桌面。 |
| 誤進 Fastboot 卡住無回應 | RK3566 原廠 U-Boot Fastboot 在 macOS 上常逾時 | 長按電源鍵 10–15 秒強制重開機即可安全退出。 |

---

## 2. 選配第 3 層：精簡版 MindTheGapps（Google Play 商店）

若使用者明確需要 Google Play 商店／Google Play 服務（約 120 MB，常駐約吃 200–250 MB RAM），從 `MindTheGapps-11.0.0-arm64` 壓縮包只抽出以下 9 個核心檔案放進 `/data/adb/modules/momobook_open/`（並重跑權限與 `chcon -R u:object_r:system_file:s0`）：

1. `system/product/priv-app/Phonesky/Phonesky.apk`
2. `system/product/priv-app/PrebuiltGmsCore/PrebuiltGmsCore.apk`
3. `system/system_ext/priv-app/GoogleServicesFramework/GoogleServicesFramework.apk`
4. `system/system_ext/priv-app/GoogleFeedback/GoogleFeedback.apk`
5. `system/product/etc/permissions/privapp-permissions-google-p.xml`
6. `system/system_ext/etc/permissions/privapp-permissions-google-se.xml`
7. `system/product/etc/sysconfig/google.xml`
8. `system/product/etc/sysconfig/google_build.xml`
9. `system/product/etc/sysconfig/google-hiddenapi-package-whitelist.xml`

重開機後驗證：`pm list packages | grep -E 'vending|gms|gsf'` 三項皆出現且可啟動 `com.android.vending/.AssetBrowserActivity`。若 Play 自動裝入肥大元件，可安全移除 `com.google.android.verifier` 與 `com.google.android.contactkeys`（`pm uninstall --user 0`）。

---

## 3. 原廠還原方案（寫入使用者 `README-RESTORE.md` 範本）

### 方案 A｜僅停用優化模組（保留 Root 與已裝 App）
於閱讀器開啟 **Magisk** App →「模組」→ 停用或移除 `momobook_open` → 重開機。

### 方案 B｜完全恢復出廠原廠系統
透過 **USB 2.0 Hub** 接上電腦，將 Phase 2 備份的原廠 `boot_<slot>.img` 寫回原 LBA：

```bash
RK="$WORKDIR/tools/rkdeveloptool-bin"
LOADER="$WORKDIR/loader/rk356x_loader_unrestricted.bin"
BK="$WORKDIR/backups"

adb reboot loader
sleep 4
$RK rd 3
sleep 3
$RK db "$LOADER"
sleep 2
$RK wl <BOOT_LBA> "$BK/boot_<slot>.img"
$RK rd
```

開機後進入閱讀器「設定 → 系統重置」，即可完全回到出廠狀態。
