const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require("electron");
const { exec } = require("child_process");
const fs = require("fs");
const http = require("http");
const path = require("path");

const APP_URL = process.env.CLIPFORGE_URL || "http://localhost:8080";
const HEALTH_URL = `${APP_URL}/health`;
const PROJECT_ROOT = path.resolve(__dirname, "..");

let mainWindow = null;

function checkHealth() {
  return new Promise((resolve) => {
    const req = http.get(HEALTH_URL, { timeout: 2500 }, (res) => {
      resolve(res.statusCode === 200);
      res.resume();
    });
    req.on("error", () => resolve(false));
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
  });
}

function startDockerCompose() {
  return new Promise((resolve) => {
    exec("docker compose up -d", { cwd: PROJECT_ROOT }, (err, stdout, stderr) => {
      if (err) {
        resolve({
          ok: false,
          message: `Failed to start Docker services: ${stderr || err.message}`,
        });
        return;
      }
      resolve({ ok: true, message: "Services started. Connecting..." });
    });
  });
}

async function waitForBackendAndLoad() {
  if (!mainWindow) return;
  const healthy = await checkHealth();
  if (healthy) {
    await mainWindow.loadURL(APP_URL);
    return;
  }

  await mainWindow.loadFile(path.join(__dirname, "loading.html"));
  // Attempt to bring up Docker services automatically
  await startDockerCompose();

  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    if (await checkHealth()) {
      if (mainWindow && !mainWindow.isDestroyed()) {
        await mainWindow.loadURL(APP_URL);
      }
      return;
    }
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: "#fafaf9",
    title: "ClipForge — AI Video Editor",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Open external links in default system browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http") && !url.startsWith(APP_URL)) {
      shell.openExternal(url);
      return { action: "deny" };
    }
    return { action: "allow" };
  });

  const menu = Menu.buildFromTemplate([
    {
      label: "ClipForge",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
        { role: "toggleDevTools" },
      ],
    },
  ]);
  Menu.setApplicationMenu(menu);

  waitForBackendAndLoad();
}

ipcMain.handle("clipforge:retry", async () => {
  const ok = await checkHealth();
  if (ok && mainWindow) {
    await mainWindow.loadURL(APP_URL);
    return { ok: true, message: "Connected!" };
  }
  return {
    ok: false,
    message: "ClipForge services are not responding yet. Ensure Docker Desktop is running.",
  };
});

ipcMain.handle("clipforge:start-stack", async () => {
  const res = await startDockerCompose();
  if (res.ok) {
    for (let i = 0; i < 15; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      if (await checkHealth()) {
        if (mainWindow && !mainWindow.isDestroyed()) {
          await mainWindow.loadURL(APP_URL);
        }
        return { ok: true, message: "Connected!" };
      }
    }
  }
  return res;
});

ipcMain.handle("clipforge:status", async () => {
  const ok = await checkHealth();
  return { ok, url: APP_URL };
});

function getPrefsPath() {
  return path.join(app.getPath("userData"), "prefs.json");
}

function getLastUploadDir() {
  try {
    const raw = fs.readFileSync(getPrefsPath(), "utf-8");
    const parsed = JSON.parse(raw);
    if (parsed.lastUploadDir && fs.existsSync(parsed.lastUploadDir)) {
      return parsed.lastUploadDir;
    }
  } catch {
    // ignore missing prefs
  }
  return app.getPath("downloads");
}

function saveLastUploadDir(dirPath) {
  try {
    fs.writeFileSync(getPrefsPath(), JSON.stringify({ lastUploadDir: dirPath }), "utf-8");
  } catch {
    // ignore write failure
  }
}

ipcMain.handle("clipforge:pick-video", async (_event, allowMultiple = false) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: allowMultiple ? "Select Source Video(s)" : "Select Replacement Video",
    defaultPath: getLastUploadDir(),
    properties: allowMultiple ? ["openFile", "multiSelections"] : ["openFile"],
    filters: [
      { name: "Video Files", extensions: ["mp4", "mov", "mkv", "webm", "avi", "m4v"] },
    ],
  });

  if (result.canceled || !result.filePaths.length) {
    return [];
  }

  saveLastUploadDir(path.dirname(result.filePaths[0]));

  return result.filePaths.map((filePath) => ({
    name: path.basename(filePath),
    buffer: fs.readFileSync(filePath),
  }));
});

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
