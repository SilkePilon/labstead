import { chromium } from '@playwright/test';

export const openBrowser = (args: string[] = []) =>
  chromium.launch({ args, ...(process.env.CHROMIUM && { executablePath: process.env.CHROMIUM }) });
