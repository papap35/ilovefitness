// E2E：在本機 wrangler dev（真的 Worker + 本機 D1）上跑，桌機 / 平板 / 手機各種尺寸檢查畫面有沒有跑版
import { defineConfig, devices } from '@playwright/test';

const PORT = 8788;
// iPhone / iPad 的裝置設定預設是 WebKit；這些尺寸用 Chromium 跑，另外有一個真的 WebKit 專案（只在 CI）
const chromium = d => ({ ...d, defaultBrowserType: 'chromium' });

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 8_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'zh-TW',
    timezoneId: 'Asia/Taipei',
    trace: 'off',
    screenshot: 'only-on-failure',
    serviceWorkers: 'block', // 測試時不要讓 SW 快取舊檔
  },
  projects: [
    { name: 'desktop-1440', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'laptop-1024', use: { viewport: { width: 1024, height: 700 } } },
    { name: 'tablet-768', use: chromium(devices['iPad Mini']) },
    { name: 'pixel-7', use: devices['Pixel 7'] },
    { name: 'iphone-se', use: chromium(devices['iPhone SE']) },
    { name: 'small-320', use: { viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
    // 真的 iPhone Safari 引擎（WebKit）：表單欄位、捲動這類只有 iPhone 才會出的跑版。本機沒裝 WebKit 時設 E2E_WEBKIT=0 跳過
    ...(process.env.E2E_WEBKIT !== '0' && (process.env.CI || process.env.E2E_WEBKIT === '1') ? [{ name: 'iphone-14-safari', use: devices['iPhone 14'] }] : []),
  ],
  webServer: {
    // 每次用全新的本機資料庫；Worker 會自己套 migrations
    command: `rm -rf .wrangler/e2e && npx wrangler dev --port ${PORT} --persist-to .wrangler/e2e --var DEV_LOGIN:1 --var NO_RATE_LIMIT:1 --var GOOGLE_CLIENT_ID:e2e.apps.googleusercontent.com`,
    url: `http://localhost:${PORT}/api/config`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
