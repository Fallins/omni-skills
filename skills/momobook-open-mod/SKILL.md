---
name: momobook-open-mod
description: >-
  momoBOOK 電子書閱讀器（黑白版 A03／彩色版 A06，Rockchip RK3566 / Android 11）無損開放式改機全流程。
  涵蓋前置訪談、工程模式操作教學、唯讀硬體與分區安全檢查、Maskrom 雙重校驗原廠備份、Magisk 解鎖安裝與 Home 鍵、
  ZRAM/WebView/lmkd 無損模組部署、文青電子紙桌面與閱讀 App 選配安裝，以及冷重開機驗收與還原手冊建立。
  當使用者說「改 momoBOOK」「momoBOOK 改開放式」「幫我刷 momoBOOK」「momoBOOK 換桌面／裝 App／還原原廠」時使用。
---

# momoBOOK 無損開放式改機 Runbook

本技能針對墨案代工的 **momoBOOK（RK3566 / Android 11 A/B 雙槽）**（含 7 吋黑白版 `EPD108_A03` 與彩色版 `EPD108_A06`），以**完全不修改唯讀系統分割區（`/system`、`/product`、`/system_ext`）**的無損策略完成改機：只修補目前啟用槽位的 `boot` 植入 Magisk，所有強化收斂於 `/data/adb/modules/momobook_open/`。

> **核心安全紅線（絕不可違反）**
> 1. **禁止盲刷黑白版 LBA 位址**：每次必先在 Phase 1 查實機 `ro.boot.slot_suffix`，並在 Phase 2 透過 `rkdeveloptool ppt` 讀取實機 GPT 確認精確 LBA 與扇區數。
> 2. **未通過雙重 SHA-256 備份校驗，絕不寫入任何分區**。
> 3. **寫入修補版 `boot` 後必立刻整塊回讀比對 SHA-256**；若不符須當場寫回原廠備份。
> 4. **先確認 `ro.boot.flash.locked=0` 與 `vbmeta` 為 `AVB0 flags=2`**；若有任一不符，立刻停止並向使用者說明風險。

---

## Phase 0｜前置訪談與需求確認（動手前必做）

先向使用者簡短說明兩件事：**（1）進入工程模式前需「系統重置」，機內原資料會清除；（2）採無損架構、原廠映像會完整備份在本機，日後可還原出廠。**

再用 `ask_question`（或簡明清單）向使用者確認：

1. **機型**：黑白版 / 彩色版 / 不確定（Phase 1 接上 ADB 實測確認）。
2. **改造程度**：
   * **（推薦）第 1 + 2 層：核心解鎖＋效能與網頁優化＋Aurora Store**（1.5 GB LZ4 ZRAM、Cromite WebView 153、PSI `lmkd`、停用 OTA 與工廠測試；不常駐 Google Play 服務，對 2 GB RAM 最輕快省電，多數書城如 Kobo、博客來、HyRead、Readmoo、Pubu、KOReader、Mihon 及瀏覽器版 Web App 皆可直接使用）。
   * **第 1 + 2 + 3 層：完整全套（額外掛載精簡版 MindTheGapps / Google Play 商店）**（提醒：GMS 常駐約吃 200–250 MB RAM，若需 Google Play 圖書或綁定 Play 授權之付費 App 再選）。
   * **僅第 1 層**：只解鎖安裝限制與 Home 鍵。
3. **桌面（Launcher）選擇**：
   * **（推薦）`inkOS`**（專為電子紙打造的極簡文青純文字桌面，支援純白高對比、換襯線字體與大留白）。
   * **`Olauncher`**（經典極簡純文字首頁）。
   * **`Niagara Launcher`**（單欄留白＋極簡圖示，可經 Aurora Store 安裝）。
   * **客製編譯版 NoLauncher**（需安裝 Android SDK）。
4. **想預裝的工具與閱讀 App**：
   * 基礎工具建議：**EinkBro**（電子紙瀏覽器）、**質感檔案 Material Files**、**Aurora Store**（未裝 Play 商店時作為免登入正版 APK 商店）。
   * 詢問使用者是否還有指定要直接側載的閱讀 App（如 KOReader、Mihon 或手邊 APK）。
5. **硬體準備確認**：
   * 一條**確定具資料傳輸功能**的 USB 線（非純充電線）。
   * Apple Silicon Mac **強烈建議透過 USB 2.0 Hub（或外接 Hub＋USB-A 轉 USB-C 線）連接**，避免 Maskrom 模式 USB 列舉卡住（詳見 [troubleshooting-and-restore.md](./references/troubleshooting-and-restore.md)）。

---

## Phase 1｜引導進入工程模式 ＋ 唯讀實機探測

### 1.1 教導使用者進入工程模式開啟 ADB
請使用者依序操作閱讀器：
1. 進入「設定」→「系統重置」（清空資料並重開機）。
2. 重開機停在**第一頁歡迎畫面**（「歡迎進入 momoBOOK 的世界」，**切勿點擊下方「下一步」或「開始」**）。
3. 在**灰色電子紙螢幕內側角落**（不要點到外圍白色邊框），每下間隔約 **0.5 秒**，依序點擊兩輪（共 6 下，**注意沒有左上角，第三下是右下**）：
   * **右上 → 左下 → 右下**
   * **右上 → 左下 → 右下**
4. 成功後會跳出 `MMI` 工程測試畫面，此時 **ADB 已自動啟用**（不需點擊畫面上任何測試項目或 USB 彈窗）。
5. 透過 **USB Hub** 接上電腦，回報「接好了」。

### 1.2 連線診斷與唯讀硬體檢查
先檢查連線：
```bash
adb devices -l
ioreg -r -c IOUSBHostDevice -w 0 | grep -E "IOUSBHostDevice|idVendor|idProduct|USB Product Name|USB Vendor Name"
```
* 若完全看不到 `momoBOOK`（`idVendor = 8711 / 0x2207`）→ **線材為純充電線**，請換資料線。
* 若看到 `idProduct = 7`（MTP only）→ 尚未成功觸發工程模式（確認第一頁與「右上→左下→右下 ×2」）。
* 若看到 `idProduct = 6` 且 `adb devices` 顯示 `device` → 立即執行唯讀探測：

```bash
adb shell '
for p in ro.build.fingerprint ro.build.type ro.build.version.release ro.build.version.sdk ro.product.cpu.abilist ro.boot.slot_suffix ro.boot.flash.locked ro.boot.verifiedbootstate ro.crypto.state ro.launcher.package.name ro.launcher.class.name; do
  echo "$p=$(getprop $p)"
done
uname -a
free -m
cat /sys/block/zram0/comp_algorithm 2>/dev/null || true
dumpsys webviewupdate | head -n 12
ls -la /dev/block/by-name /system/product /system/system_ext
pm list packages | grep -iE "moan|momo|mas|abupdate|rockchip|mgs|DeviceTest|StressTest|cghs|webview"
'
```

**檢查點（必須全數符合才進 Phase 2）**：
* `ro.boot.flash.locked=0`、`ro.boot.verifiedbootstate=orange`、`ro.crypto.state=unsupported`
* 記下目前槽位 `SLOT`（`_a` 或 `_b`，實測多為 `_b`）與 `ro.build.fingerprint`（辨識 `A03` 黑白 / `A06` 彩色）。

---

## Phase 2｜建置工具、進 Maskrom 讀 GPT 與雙重校驗原廠備份

建立永久工作與備份目錄（依機型命名，例如 `WORKDIR=~/Documents/momobook-mod`）：
```bash
mkdir -p "$WORKDIR"/{tools,loader,backups,magisk,module,apks}
```

### 2.1 編譯 `rkdeveloptool` 與製作 RAM-only 無限制 Loader
1. 確認本機具 `clang++` 與 Homebrew `libusb`（若缺 `libusb` 先 `brew install libusb`）。
2. 下載並直接編譯 `rockchip-linux/rkdeveloptool`（無需 `cmake`）：
   ```bash
   cd "$WORKDIR/tools"
   [ -d rkdeveloptool ] || git clone --depth 1 https://github.com/rockchip-linux/rkdeveloptool.git
   cd rkdeveloptool
   printf '#define PACKAGE_VERSION "1.32"\n#define PACKAGE_NAME "rkdeveloptool"\n' > config.h
   clang++ -std=c++11 -O2 -I. -I/opt/homebrew/include/libusb-1.0 \
     main.cpp RKBoot.cpp RKComm.cpp RKDevice.cpp RKImage.cpp RKLog.cpp RKScan.cpp crc.cpp \
     -L/opt/homebrew/lib -lusb-1.0 -liconv -o ../rkdeveloptool-bin
   ```
3. 下載官方 RK3566 471/472 元件並以隨附的 [pack_loader.cpp](./scripts/pack_loader.cpp) 修補 32 MiB 讀取上限、打包為 `rk356x_loader_unrestricted.bin`，再用 `rkdeveloptool-bin unpack` 驗證格式：
   ```bash
   cd "$WORKDIR/loader"
   curl -fSL -o rk3566_ddr_1056MHz_v1.26.bin https://raw.githubusercontent.com/rockchip-linux/rkbin/master/bin/rk35/rk3566_ddr_1056MHz_v1.26.bin
   curl -fSL -o rk356x_usbplug_v1.17.bin https://raw.githubusercontent.com/rockchip-linux/rkbin/master/bin/rk35/rk356x_usbplug_v1.17.bin
   clang++ -std=c++11 -O2 -I"$WORKDIR/tools" -I"$WORKDIR/tools/rkdeveloptool" -I/opt/homebrew/include/libusb-1.0 \
     <SKILL_DIR>/scripts/pack_loader.cpp "$WORKDIR/tools/rkdeveloptool/crc.cpp" -o "$WORKDIR/tools/pack_loader"
   "$WORKDIR/tools/pack_loader" rk3566_ddr_1056MHz_v1.26.bin rk356x_usbplug_v1.17.bin rk356x_loader_unrestricted.bin
   ```

### 2.2 進入 Maskrom、讀真實 GPT 並雙重校驗備份
```bash
RK="$WORKDIR/tools/rkdeveloptool-bin"
LOADER="$WORKDIR/loader/rk356x_loader_unrestricted.bin"
BK="$WORKDIR/backups"

adb reboot loader
# 等待 $RK ld 顯示 Loader -> $RK rd 3 -> 等待顯示 Maskrom
$RK db "$LOADER"
sleep 2
$RK ppt   # 核對 boot_a、boot_b、vbmeta_a/b、dtbo、misc 的精確 LBA 與扇區數！
```
依實機 `ppt` 結果（標準為 `boot_b` = `0x44000` / 196608、`boot_a` = `0x14000` / 196608、`vbmeta_b` = `0x13800` / 2048、`vbmeta_a` = `0x13000` / 2048、`dtbo_b` = `0x11000` / 8192、`misc` = `0x0D000` / 8192）備份所有關鍵分區並**雙重讀取目前槽位 `boot` 比對 SHA-256**：
* 確認兩次讀取 SHA-256 完全相同、魔術字為 `ANDROID!`（header v2）、`vbmeta` 魔術字為 `AVB0` 且 `flags=2`。
* 寫出 `$BK/SHA256SUMS.txt` 後執行 `$RK rd` 重開回 Android。

---

## Phase 3｜實機植入 Magisk ＋ `bootstrap.rc`、寫入與回讀校驗

1. 從 `topjohnwu/Magisk` GitHub Releases 下載正式版 `Magisk-*.apk`（**避開 `app-debug.apk`**），解壓取出 `assets/` 與 `lib/arm64-v8a/lib*.so`（去 `lib` 與 `.so`），與備份的原廠 `boot_<slot>.img` 一併推至 `/data/local/tmp/magisk_patch/`。
2. 準備 `bootstrap.rc`（在 Zygote 啟動前解鎖安裝與 Home 鍵，開機完成後授權 ADB uid 2000 Root）：
   ```rc
   on post-fs-data
       exec u:r:magisk:s0 0 0 -- /debug_ramdisk/magisk resetprop ro.build.type userdebug
       exec u:r:magisk:s0 0 0 -- /debug_ramdisk/magisk resetprop ro.launcher.package.name ""
       exec u:r:magisk:s0 0 0 -- /debug_ramdisk/magisk resetprop ro.launcher.class.name ""

   on property:sys.boot_completed=1
       exec u:r:magisk:s0 0 0 -- /debug_ramdisk/magisk --sqlite "REPLACE INTO policies (uid,policy,until,logging,notification) VALUES (2000,2,0,1,0);"
   ```
3. 在裝置端執行官方修補並打包 `overlay.d/bootstrap.rc`：
   ```bash
   cd /data/local/tmp/magisk_patch
   ./magisk --preinit-device   # 確認為 cache
   BOOTMODE=true KEEPVERITY=true KEEPFORCEENCRYPT=false PATCHVBMETAFLAG=true sh ./boot_patch.sh ./boot_b.img
   ./magiskboot unpack ./new-boot.img
   ./magiskboot cpio ramdisk.cpio "mkdir 0750 overlay.d" || true
   ./magiskboot cpio ramdisk.cpio "add 0644 overlay.d/bootstrap.rc bootstrap.rc"
   ./magiskboot repack ./new-boot.img ./boot_b_patched.img
   ```
4. 拉回 `boot_b_patched.img` 算 SHA-256 → 進 Maskrom 載入 RAM-only Loader → `$RK wl <BOOT_LBA> boot_b_patched.img` → **立刻 `$RK rl <BOOT_LBA> 196608 /tmp/verify.img` 比對 SHA-256（若不符立刻寫回原廠 `$BK/boot_b.img`！）** → 吻合才 `$RK rd` 重開機。
5. 等 `sys.boot_completed=1` 後驗證並補齊 `/data/adb/magisk` 模組環境（避免 `Magisk environment incomplete, abort`）：
   * 驗證 `getprop ro.build.type` == `userdebug`、`ro.launcher.package.name` 為空、`/debug_ramdisk/su -c id` == `uid=0(root)`、`adb install -r Magisk-*.apk` 成功。
   * 複製 `busybox magiskboot magiskinit magiskpolicy magisk init-ld bootctl util_functions.sh boot_patch.sh addon.d.sh module_installer.sh uninstaller.sh` 至 `/data/adb/magisk/`，並執行 `chown -R 0:0`、`chmod -R 755`、`chcon -R u:object_r:system_file:s0`。

---

## Phase 4｜部署無損模組 `momobook_open`（依使用者所選層級）

若使用者選擇第 1+2 層（或含第 3 層），在 `/data/adb/modules/momobook_open/` 建立：
* `module.prop`
* `system.prop`：`ro.build.type=userdebug`、清空 `ro.launcher.*`、PSI `lmkd` 參數（`ro.lmk.kill_heaviest_task=true`、`ro.lmk.swap_free_low_percentage=10`、`ro.lmk.thrashing_limit=30`）。
* `service.sh`：背景延遲 2 秒掛載 **1.5 GB LZ4 ZRAM**（`1610612736` bytes，務必使用 `/system/bin/mkswap` 與 `/system/bin/swapon -p 32767 /dev/block/zram0` 絕對路徑與旗標前置）。
* `system/priv-app/StressTest/.replace`（若實機存在 `/system/priv-app/StressTest`）。
* `system/product/app/webview/.replace` ＋ 最新 `uazo/cromite` 官方 `arm64_SystemWebView.apk`（命名為 `webview.apk`）。
* **（若使用者選配第 3 層精簡 Google Play）**：依 [troubleshooting-and-restore.md](./references/troubleshooting-and-restore.md) 加入精簡 MindTheGapps 的 9 個核心檔案。

套用權限與 SELinux 標籤（缺一不可）：
```bash
chown -R 0:0 /data/adb/modules/momobook_open
find /data/adb/modules/momobook_open -type d -exec chmod 755 {} +
find /data/adb/modules/momobook_open -type f -exec chmod 644 {} +
chmod 755 /data/adb/modules/momobook_open/service.sh
chcon -R u:object_r:system_file:s0 /data/adb/modules/momobook_open
```
停用原廠 OTA（防止日後切槽覆蓋 Magisk）與工廠測試程式：
```bash
for p in com.abupdate.fota_demo_iot android.rockchip.update.service \
         com.mgs.agingtest com.mgs.factorytest com.DeviceTest \
         com.android.traceur com.android.dreams.basic com.android.dreams.phototable \
         com.android.wallpaper.livepicker com.android.dynsystem; do
  pm disable-user --user 0 "$p" 2>/dev/null || true
done
```
重開機並驗證：`free -m` 顯示 `Swap: 1535`、`dumpsys webviewupdate` 顯示新版 Cromite WebView、`ro.lmk.kill_heaviest_task=true`、`StressTest` 已遮蔽。

---

## Phase 5｜安裝自選桌面與閱讀 App ＋ 電子紙體驗調校

依 Phase 0 使用者選擇下載官方正式版 APK 並以 `adb install -r` 安裝：
* **文青極簡桌面（預設推薦）**：`gezimos/inkOS`（GitHub Releases）或 `tanujnotes/Olauncher`。
* **常用工具**：`plateaukao/einkbro`（`arm64-v8a`）、`zhanghai/MaterialFiles`（`fdroid` release）、`com.aurora.store`（F-Droid 官方 repo，若未裝 Play 商店）。
* **使用者額外指定之閱讀 App**（或引導其於機上透過 Aurora Store 匿名安裝 Kobo、博客來、HyRead、Readmoo、Pubu、KOReader、Mihon）。

設定預設主畫面與電子紙最佳化：
```bash
# 1. 設為 Android 11 預設 HOME Role 並加速預編譯
cmd role add-role-holder --user 0 android.app.role.HOME <LAUNCHER_PKG>
cmd package set-home-activity <LAUNCHER_PKG>/<HOME_ACTIVITY>
cmd package compile -m speed -f <LAUNCHER_PKG>

# 2. 完成開機導覽旗標，避免重開機跳回設定精靈
settings put global device_provisioned 1
settings put secure user_setup_complete 1

# 3. 關閉動畫減少電子紙殘影
settings put global window_animation_scale 0
settings put global transition_animation_scale 0
settings put global animator_duration_scale 0

# 4. 預先開放 Aurora Store 與質感檔案的 APK 安裝權限
appops set com.aurora.store REQUEST_INSTALL_PACKAGES allow
appops set me.zhanghai.android.files REQUEST_INSTALL_PACKAGES allow

# 5. 保留 USB 傳檔與 ADB 雙模式 + 台北時區
setprop persist.sys.usb.config mtp,adb
setprop persist.sys.timezone Asia/Taipei
```

---

## Phase 6｜最終冷重開機驗收 ＋ 建立還原手冊

1. 在 `$WORKDIR/README-RESTORE.md` 寫下本機實測資訊、原廠備份檔與 SHA-256、已套用模組清單、以及「停用模組」與「完全刷回原廠 `boot`」指令（範本見 [troubleshooting-and-restore.md](./references/troubleshooting-and-restore.md)）。
2. 執行一次完整 `adb reboot` 冷重開機，等 `sys.boot_completed=1` 後逐項確認：
   * `ro.build.type=userdebug`、`ro.launcher.package.name` 為空
   * `Swap: 1535 MiB`、`Current WebView package` 為新版 Cromite
   * `android.app.role.HOME` 為使用者選定的桌面
   * 送出 `adb shell input keyevent KEYCODE_HOME` 確認螢幕直接呈現新桌面。
3. 回報驗收結果、備份與還原手冊路徑，並提供桌面快速調校建議（如 `inkOS` 長按空白處設純白底黑字、5–7 個精選書城、長按書城改名與換襯線字體）。
