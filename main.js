const { app, BrowserWindow, Tray, Menu, ipcMain, screen, shell, nativeImage } = require('electron');
const path = require('path');

const DASHBOARD_URL = 'https://revisince99.github.io/dv_2team/';
const APP_TITLE = 'DV 광고 2팀';

let mainWindow = null;
let popupWindow = null;
let tray = null;
let isQuitting = false;
let shownTrayHint = false;
let popupHideTimer = null;
let unreadCount = 0;

// Prevent multiple instances
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });
}

function getIconPath() {
  return path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
}

function showMainWindow(navigatePayload = null) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  if (navigatePayload) {
    mainWindow.webContents.send('dv:navigate', navigatePayload);
  }
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1420,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: APP_TITLE,
    icon: getIconPath(),
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#F4F6F9',
      symbolColor: '#374151',
      height: 36
    },
    backgroundColor: '#F4F6F9',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false // Keep Supabase Realtime & timers alive in tray!
    }
  });

  // Load live GitHub Pages dashboard (always fresh, no reinstall needed on HTML updates)
  mainWindow.loadURL(`${DASHBOARD_URL}?_desktop=1&_t=${Date.now()}`);

  // Open external links (Naver Ads, Notion, etc.) in user's default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url.startsWith(DASHBOARD_URL)) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  // Close (X) minimizes to System Tray instead of quitting (KakaoTalk behavior)
  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
      if (!shownTrayHint) {
        shownTrayHint = true;
        showKakaoStylePopup({
          kind: 'notice',
          author: APP_TITLE,
          title: '트레이에서 백그라운드 실행 중입니다',
          body: '창을 닫아도 새 공지 · 투표 · 댓글 알림이 바로 도착합니다.',
          actionLabel: '창 열기',
          durationMs: 5000
        });
      }
    }
  });
}

function createPopupWindow() {
  popupWindow = new BrowserWindow({
    width: 368,
    height: 148,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  popupWindow.setAlwaysOnTop(true, 'screen-saver');
  popupWindow.loadFile(path.join(__dirname, 'popup.html'));
}

function positionPopupBottomRight() {
  if (!popupWindow || popupWindow.isDestroyed()) return;
  const { workArea } = screen.getPrimaryDisplay();
  const [w, h] = popupWindow.getSize();
  const x = workArea.x + workArea.width - w - 16;
  const y = workArea.y + workArea.height - h - 16;
  popupWindow.setPosition(x, y, false);
}

function showKakaoStylePopup(payload) {
  if (!popupWindow || popupWindow.isDestroyed()) createPopupWindow();
  positionPopupBottomRight();
  const durationMs = payload.durationMs || (payload.isUpdate ? 12000 : 8000);
  popupWindow.webContents.send('dv:popup-data', { ...payload, durationMs });
  popupWindow.showInactive();

  clearTimeout(popupHideTimer);
  popupHideTimer = setTimeout(() => {
    if (popupWindow && !popupWindow.isDestroyed()) popupWindow.hide();
  }, durationMs + 250);
}

function updateTrayMenu() {
  if (!tray) return;
  const loginSettings = app.getLoginItemSettings();
  const menu = Menu.buildFromTemplate([
    {
      label: unreadCount > 0 ? `대시보드 열기 (미확인 ${unreadCount}건)` : '대시보드 열기',
      click: () => showMainWindow()
    },
    {
      label: '최신 버전 새로고침',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadURL(`${DASHBOARD_URL}?_desktop=1&_t=${Date.now()}`);
          showMainWindow();
        }
      }
    },
    { type: 'separator' },
    {
      label: 'Windows 시작 시 자동 실행',
      type: 'checkbox',
      checked: !!loginSettings.openAtLogin,
      click: (item) => {
        app.setLoginItemSettings({ openAtLogin: item.checked });
        updateTrayMenu();
      }
    },
    { type: 'separator' },
    {
      label: '완전 종료',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);
  tray.setContextMenu(menu);
  tray.setToolTip(unreadCount > 0 ? `${APP_TITLE} (미확인 알림 ${unreadCount}건)` : `${APP_TITLE} · 백그라운드 실행 중`);
}

function createTray() {
  const iconImg = nativeImage.createFromPath(getIconPath());
  tray = new Tray(iconImg);
  updateTrayMenu();
  tray.on('click', () => showMainWindow());
  tray.on('double-click', () => showMainWindow());
}

app.whenReady().then(() => {
  // Enable auto-start on Windows login by default (only in packaged app)
  if (app.isPackaged) {
    try {
      const cur = app.getLoginItemSettings();
      if (!cur.wasOpenedAtLogin && cur.openAtLogin === false) {
        app.setLoginItemSettings({ openAtLogin: true });
      }
    } catch (e) {}
  }

  createMainWindow();
  createPopupWindow();
  createTray();

  ipcMain.on('dv:notify', (_e, payload) => {
    showKakaoStylePopup(payload || {});
  });

  ipcMain.on('dv:set-unread', (_e, count) => {
    unreadCount = Number(count) || 0;
    updateTrayMenu();
  });

  ipcMain.on('dv:set-theme', (_e, isDark) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try {
      const dark = Boolean(isDark);
      mainWindow.setBackgroundColor(dark ? '#0F1117' : '#F4F6F9');
      if (typeof mainWindow.setTitleBarOverlay === 'function') {
        mainWindow.setTitleBarOverlay({
          color: dark ? '#0F1117' : '#F4F6F9',
          symbolColor: dark ? '#CBD5E1' : '#374151',
          height: 36
        });
      }
    } catch (err) {}
  });

  ipcMain.on('dv:reload-app', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.loadURL(`${DASHBOARD_URL}?_desktop=1&_t=${Date.now()}`);
    }
  });

  ipcMain.on('dv:popup-click', (_e, payload) => {
    clearTimeout(popupHideTimer);
    if (popupWindow && !popupWindow.isDestroyed()) popupWindow.hide();
    showMainWindow(payload || {});
  });

  ipcMain.on('dv:popup-close', () => {
    clearTimeout(popupHideTimer);
    if (popupWindow && !popupWindow.isDestroyed()) popupWindow.hide();
  });
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('window-all-closed', (e) => {
  if (!isQuitting) e.preventDefault();
});
