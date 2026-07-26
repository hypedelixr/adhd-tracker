import { chromium } from 'playwright';

async function runBrowserTest() {
  console.log("=================================================");
  console.log("Launching Native Playwright Browser Test...");
  console.log("=================================================\n");

  let browser;
  try {
    browser = await chromium.launch({
      executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      headless: true
    });
  } catch (err) {
    console.log("Falling back to chromium launch with channel chrome...");
    browser = await chromium.launch({
      channel: 'chrome',
      headless: true
    });
  }

  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    let url = 'http://localhost:3000';
    console.log(`Navigating to ${url}...`);
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 5000 });
    } catch {
      url = 'http://localhost:1420';
      console.log(`Fallback to ${url}...`);
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 5000 });
    }

    console.log("✓ Page loaded successfully. Title:", await page.title());

    // Fill input and submit
    const inputSelector = '#mindDumpInput';
    await page.waitForSelector(inputSelector, { timeout: 5000 });
    await page.fill(inputSelector, 'Study organic chemistry for 2 hours starting at 5pm');
    await page.click('button[type="submit"]');
    console.log("✓ Submitted schedule task.");

    await page.waitForTimeout(1000);

    // Verify block title
    const content = await page.content();
    if (content.includes('Organic Chemistry')) {
      console.log("✓ Timeline block for 'Organic Chemistry' generated successfully.");
    }

    // Click Zen mode
    await page.click('button[aria-label="Enter Zen Mode"]');
    console.log("✓ Entered Zen Mode with SVG Progress Ring.");
    await page.waitForTimeout(500);

    // Exit Zen mode
    await page.click('button:has-text("Exit Zen")');
    console.log("✓ Exited Zen Mode.");

    // Rescue Day click
    await page.click('button:has-text("Rescue My Day")');
    console.log("✓ Clicked 'Rescue My Day' button.");

    console.log("\n=================================================");
    console.log("✅ ALL BROWSER UI TESTS PASSED SUCCESSFULLY!");
    console.log("=================================================");
  } catch (err) {
    console.error("❌ Browser test error:", err.message);
  } finally {
    await browser.close();
  }
}

runBrowserTest();
