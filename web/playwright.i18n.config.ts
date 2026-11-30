import { defineConfig } from "@playwright/test"

const port = process.env.SWB_I18N_PLAYWRIGHT_PORT ?? "4186"
const baseURL = `http://localhost:${port}`

export default defineConfig({
  testDir: "./tests",
  testMatch: "i18n.spec.ts",
  outputDir: "test-results/i18n-failures",
  fullyParallel: true,
  workers: 4,
  timeout: 90_000,
  use: {
    baseURL,
    browserName: "chromium",
    locale: "en-US",
    timezoneId: "UTC",
    reducedMotion: "reduce",
  },
  webServer: {
    command: `${process.env.PLAYWRIGHT_PYTHON ?? "../.venv/bin/python"} tests/channel_modes_fixture.py`,
    env: { SWB_PLAYWRIGHT_PORT: port },
    url: `${baseURL}/auth/session`,
  },
})
