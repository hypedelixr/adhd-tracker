import { defineConfig } from '@playwright/test';

export default defineConfig({
  use: {
    channel: 'chrome',
    baseURL: 'http://localhost:5173',
  },
});
